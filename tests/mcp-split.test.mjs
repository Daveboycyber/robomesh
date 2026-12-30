import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { after, before, test } from "node:test";
import { createApp } from "../server/app.ts";
import { splitOf } from "../server/mesh/mesh.service.ts";

test("splitOf records an 80/20 physical/compute split that sums to the owner amount", () => {
  const s = splitOf(10, 0, 300);
  assert.equal(s.fee, 0.3);
  assert.equal(s.owner, 9.7);
  assert.equal(+(s.physical + s.compute).toFixed(7), s.owner);
  assert.equal(s.physical, 7.76);
  assert.equal(s.compute, 1.94);
});

test("splitOf keeps the whole owner amount on a full refund", () => {
  const s = splitOf(5, 5, 300);
  assert.equal(s.owner, 0);
  assert.equal(s.physical, 0);
  assert.equal(s.compute, 0);
  assert.equal(s.refund, 5);
});

let app, base;
before(async () => {
  Object.assign(process.env, { PI_NETWORK_API_KEY: "test-key", PHYSICAL_SHARE: "0.8" });
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
});
after(() => app?.close());

test("MCP initialize and tools/list answer JSON-RPC", async () => {
  const init = await fetch(`${base}/api/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
  });
  const body = await init.json();
  assert.equal(body.ok, true);
  assert.equal(body.jsonrpc, "2.0");
  assert.equal(body.result.serverInfo.name, "robomesh-mcp");

  const listed = await fetch(`${base}/api/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
  });
  const tools = await listed.json();
  const names = tools.result.tools.map((t) => t.name);
  assert.deepEqual(names, ["discover_robots", "broadcast_task", "award_bid", "verify_execution", "list_context", "delegate_subtask"]);
});

test("MCP broadcast_task posts a task and returns its key", async () => {
  const res = await fetch(`${base}/api/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0", id: 3, method: "tools/call",
      params: { name: "broadcast_task", arguments: { title: "Inspect dock 4", amount: 2, capability: "inspect" } },
    }),
  });
  const body = await res.json();
  const text = body.result.content[0].text;
  const data = JSON.parse(text);
  assert.equal(data.task.title, "Inspect dock 4");
  assert.equal(data.task.needs, "inspect");
  assert.match(data.taskKey, /^[a-f0-9]{48}$/);
});

const rpc = async (name, args, headers = {}) => {
  const res = await fetch(`${base}/api/mcp`, {
    method: "POST", headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name, arguments: args } }),
  });
  const { result } = await res.json();
  return { failed: result.isError, text: result.content[0].text };
};

test("MCP does not keep task keys for whoever asks next", async () => {
  const posted = JSON.parse((await rpc("broadcast_task", { title: "Sweep bay 2", amount: 1 })).text);
  const agent = await (await fetch(`${base}/api/agents`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Sweeper", maker: "Lab", role: "Cleaner", capabilities: ["sweep"] }),
  })).json();
  await fetch(`${base}/api/bids`, {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${agent.agentToken}` },
    body: JSON.stringify({ taskId: posted.task.id, amount: 1, eta: "1 min" }),
  });
  const args = { taskId: posted.task.id, agentId: agent.agent.id };
  assert.match((await rpc("award_bid", args)).text, /taskKey is required/);
  assert.equal((await rpc("award_bid", { ...args, taskKey: posted.taskKey })).failed, false);
  assert.match((await rpc("verify_execution", { taskId: posted.task.id, summary: "Done" })).text, /taskKey is required/);
});

test("MCP asks a signing agent for its signature, not just its token", async () => {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const sigFor = (path, text) => {
    const t = Date.now();
    const message = ["robomesh/1", "POST", path, t, createHash("sha256").update(text).digest("hex")].join("\n");
    return `t=${t}, sig=${sign(null, Buffer.from(message), privateKey).toString("base64url")}`;
  };
  const card = JSON.stringify({ name: "Signer", maker: "Lab", role: "Lead", capabilities: ["lead"], publicKey: publicKey.export({ format: "jwk" }).x });
  const joined = await (await fetch(`${base}/api/agents`, {
    method: "POST", headers: { "Content-Type": "application/json", "RoboMesh-Signature": sigFor("/api/agents", card) }, body: card,
  })).json();
  const args = { parentId: "ts_none", title: "Help", offer: 0.1, agentToken: joined.agentToken };
  assert.match((await rpc("delegate_subtask", args)).text, /RoboMesh-Signature/);
  const body = JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "delegate_subtask", arguments: args } });
  const signed = await rpc("delegate_subtask", args, { "RoboMesh-Signature": sigFor("/api/mcp", body) });
  assert.match(signed.text, /parent task/, "with a signature it gets as far as looking for the job");
});

test("MCP posting has the same limit as the HTTP API", async () => {
  let last;
  for (let i = 0; i < 21; i++) last = await rpc("broadcast_task", { title: `Job ${i}`, amount: 1 });
  assert.match(last.text, /Too many requests/);
});
