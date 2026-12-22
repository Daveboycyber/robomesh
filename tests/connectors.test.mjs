import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { connect, readParts, stateOf } from "../connectors/a2a/a2a-client.mjs";
import { bridge, capabilitiesOf } from "../connectors/a2a/bridge.mjs";
import { awardIsGenuine, fitReport } from "../connectors/lib/mesh-agent.mjs";
import { flightOffset, mapPoint, namedPlace } from "../connectors/lib/places.mjs";
import { quote as flightQuote, where as flightWhere } from "../connectors/px4/agent.mjs";
import { quote as driveQuote, TURTLE_PLACES, where as driveWhere } from "../connectors/ros2/agent.mjs";

// Connector logic without robots: places, prices, award checks, and the A2A client against a stand-in agent.

test("titles name places or coordinates, and the longest name wins", () => {
  assert.equal(namedPlace("Inspect rack 10 now", { "rack 1": { x: 1 }, "rack 10": { x: 10 } }).x, 10);
  assert.equal(namedPlace("Inspect rack 1", { "rack 10": { x: 10 } }), null);
  assert.deepEqual(mapPoint("Go to 3.5, -2"), { name: "(3.5, -2)", x: 3.5, y: -2 });
  assert.deepEqual(mapPoint("Go to x=4 y=1.5"), { name: "(4, 1.5)", x: 4, y: 1.5 });
  assert.equal(mapPoint("Water the plants"), null);
  assert.deepEqual(flightOffset("Roof 40m north 20 m west at 15m"), { name: "40 m north, -20 m east", north: 40, east: -20, alt: 15 });
  assert.deepEqual(flightOffset("Survey 30 metres south"), { name: "-30 m north, 0 m east", north: -30, east: 0 });
  assert.equal(flightOffset("Inspect rack 4"), null);
});

test("ground robots price by distance and skip what they cannot reach", () => {
  const task = { offer: 2, limit: null, round: 1 };
  assert.equal(driveWhere("Bring parts to rack 4", TURTLE_PLACES).name, "rack 4");
  assert.equal(driveQuote(task, { x: 1, y: 1 }, { x: 9, y: 9 }), 1.8, "within the offer it asks a little under it");
  assert.equal(driveQuote({ offer: 0.5, limit: null, round: 1 }, { x: 0, y: 0 }, { x: 30, y: 0 }), null, "30 m costs more than 0.5 Pi");
  assert.equal(driveQuote({ offer: 2, limit: 1, round: 2 }, { x: 0, y: 0 }, { x: 1, y: 0 }), 1, "a counter-offer caps it");
});

test("drones price there and back, and stay in range and under 120 m", () => {
  const task = { offer: 2, limit: null, round: 1 };
  assert.equal(flightQuote(task, flightWhere("Roof 40m north", {})), 1.8);
  assert.equal(flightQuote(task, { north: 400, east: 0 }), null, "out of range");
  assert.equal(flightQuote(task, { north: 10, east: 0, alt: 150 }), null, "too high");
  assert.equal(flightQuote({ offer: 0.5, limit: null, round: 1 }, { north: 200, east: 0 }), null, "costs more than offered");
});

test("an award counts only with RoboMesh's signature", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const meshKey = publicKey.export({ format: "jwk" }).x;
  const task = { id: "ts_1", award: { amount: 1.5, at: 123 } };
  task.award.sig = sign(null, Buffer.from(["robomesh/1 award", "ts_1", "ag_1", "1.50", 123].join("\n")), privateKey).toString("base64url");
  assert.equal(awardIsGenuine(task, "ag_1", meshKey), true);
  assert.equal(awardIsGenuine(task, "ag_2", meshKey), false, "not for another agent");
  assert.equal(awardIsGenuine({ ...task, award: { ...task.award, amount: 9 } }, "ag_1", meshKey), false, "not for another price");
  assert.equal(awardIsGenuine({ ...task, award: { ...task.award, sig: undefined } }, "ag_1", meshKey), false);
  assert.equal(awardIsGenuine(task, "ag_1", null), true, "a mesh with no key has nothing to check");
});

test("reports are cut to what the mesh accepts", () => {
  const r = fitReport({ summary: `a\n${"b".repeat(300)}`, telemetry: "  ", outputHash: "x".repeat(200) });
  assert.equal(r.summary.length, 160);
  assert.ok(!r.summary.includes("\n"));
  assert.equal(r.telemetry, undefined);
  assert.equal(r.outputHash.length, 128);
});

// A stand-in A2A agent that answers in either version, chosen per test.
let server, base, version;
const calls = [];
before(async () => {
  server = createServer(async (req, res) => {
    const send = (body) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(body)); };
    if (req.url === "/.well-known/agent-card.json") {
      return send(version === "1.0"
        ? { name: "Stub", description: "Test agent", provider: { organization: "Lab" }, supportedInterfaces: [{ url: `http://0.0.0.0:${new URL(base).port}/rpc`, protocolBinding: "JSONRPC", protocolVersion: "1.0" }], skills: [{ id: "inspect", tags: ["Mapping"] }, { id: "robomesh-quote" }] }
        : { name: "Stub", protocolVersion: "0.3.0", url: `${base}/rpc`, preferredTransport: "JSONRPC", skills: [{ id: "deliver" }] });
    }
    let raw = "";
    for await (const chunk of req) raw += chunk;
    let parsed;
    try { parsed = raw ? JSON.parse(raw) : null; } catch { return send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "bad json" } }); }
    if (!parsed) return send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "empty" } });
    const { id, method, params } = parsed;
    calls.push({ method, version: req.headers["a2a-version"] ?? null, params });
    const v1 = version === "1.0";
    const data = (params?.message?.parts ?? []).find((p) => p.data !== undefined)?.data ?? {};
    if (method === (v1 ? "SendMessage" : "message/send") && data.robomesh === "quote") {
      const parts = [v1 ? { data: { amount: 1.25, eta: "1 min" } } : { kind: "data", data: { amount: 1.25 } }];
      return send({ jsonrpc: "2.0", id, result: v1 ? { message: { role: "ROLE_AGENT", parts } } : { kind: "message", role: "agent", parts } });
    }
    const task = (state) => v1
      ? { id: "t1", contextId: "c1", status: { state: `TASK_STATE_${state.toUpperCase()}` }, artifacts: state === "completed" ? [{ name: "report", parts: [{ text: "All clear" }, { data: { photos: 2 } }] }] : [] }
      : { kind: "task", id: "t1", contextId: "c1", status: { state }, artifacts: state === "completed" ? [{ name: "report", parts: [{ kind: "text", text: "All clear" }] }] : [] };
    if (method === (v1 ? "SendMessage" : "message/send")) return send({ jsonrpc: "2.0", id, result: v1 ? { task: task("working") } : task("working") });
    if (method === (v1 ? "GetTask" : "tasks/get")) return send({ jsonrpc: "2.0", id, result: task(data.fail ? "failed" : "completed") });
    send({ jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } });
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test("A2A states and parts read the same in both versions", () => {
  assert.equal(stateOf("TASK_STATE_INPUT_REQUIRED"), "input-required");
  assert.equal(stateOf("completed"), "completed");
  assert.deepEqual(readParts([{ text: "a" }, { kind: "text", text: "b" }, { data: { x: 1 } }, { kind: "data", data: 2 }]), { text: "a\nb", data: [{ x: 1 }, 2] });
});

for (const v of ["1.0", "0.3"]) {
  test(`A2A ${v}: card, quote and a finished task go through the bridge`, async () => {
    version = v;
    calls.length = 0;
    const agent = await connect(base);
    assert.equal(agent.version, v);
    if (v === "1.0") assert.equal(agent.url, `${base}/rpc`, "a card saying 0.0.0.0 is reached on the host the card came from");
    const b = bridge(agent);
    const task = { id: "ts_1", title: "Inspect rack 4", needs: "inspect", offer: 2, limit: null, round: 1, award: { amount: 1.25 } };
    if (v === "1.0") {
      assert.deepEqual(b.card.capabilities, ["inspect", "mapping"]);
      assert.equal(b.card.maker, "Lab");
      assert.equal(await b.price(task), 1.25, "it asked the agent");
    } else {
      assert.equal(await b.price(task), 1.7, "no quote skill: a share of the offer");
    }
    const report = await b.work(task, () => {});
    assert.match(report.summary, /All clear/);
    assert.match(report.outputHash, /^[a-f0-9]{64}$/);
    const methods = calls.map((c) => c.method);
    assert.ok(methods.includes(v === "1.0" ? "GetTask" : "tasks/get"), methods.join());
    assert.ok(calls.every((c) => c.version === (v === "1.0" ? "1.0" : null)));
  });
}
