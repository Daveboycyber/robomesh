/**
 * Everyday use of encrypted rooms, end to end: real relay, real API, the same client the app and
 * the connectors use. Needs Docker: npm run test:relay
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { MeshService } from "../../server/mesh/mesh.service.ts";
import { PriceEngine } from "../../server/protocol/price.ts";
import { ProtocolService } from "../../server/protocol/protocol.service.ts";
import { bodies, joined, paired, until, world } from "./harness.mjs";

let w;
before(async () => { w = await world(); });
after(() => w?.close());

test("a job from award to report: talk, pair, share a location, close", async () => {
  const kite = await w.robot("Kite");
  const job = await w.job(kite);
  const robot = w.join(kite, job.id), op = w.operator(job);
  await joined(robot);
  op.send("instruction", { text: "Use the north door" });
  await until("the instruction arrives", () => bodies(robot).length === 1);
  assert.throws(() => robot.send("location", { x: 1, y: 2 }), { code: "not-paired" });
  await paired(op, robot);
  robot.send("location", { x: 1, y: 2 });
  await until("the location arrives", () => bodies(op).length === 2);

  // The last message is sent just before the report, and must still arrive.
  robot.send("status", { text: "Done" });
  assert.ok(await robot.flushed());
  await kite.mesh.call("POST", "/work", { taskId: job.id, summary: "Inspected" });
  await robot.finish();
  await until("the operator's room closes", () => op.status === "closed");
  assert.deepEqual(bodies(op).at(-1), { text: "Done" });
  assert.equal(op.view().members.length, 0, "keys are gone");
  await until("the relay's copy is deleted", async () => !(await w.streams()).some((s) => s.includes(op.view().room)));
  const { room } = await w.call("POST", `/rooms/${job.id}/operator`, { publicKey: op.server.room.operatorKey }, job.key);
  assert.equal(room.receipts.length, 2);
  assert.equal(room.receipts[0].head, room.receipts[1].head, "both signed for the same messages");
});

test("a helper waits for the operator, and leaves when its part is done", async () => {
  const [lead, reef] = [await w.robot("Lead"), await w.robot("Reef")];
  const job = await w.job(lead);
  const a = w.join(lead, job.id), op = w.operator(job);
  await paired(op, a);
  op.send("note", "before");
  const part = await w.job(reef, "Hold the light", lead, job.id);
  const b = w.join(reef, job.id);
  await until("the helper waits", () => b.status === "waiting" && op.server?.room.members.some((m) => m.id === reef.id && m.state === "waiting"));
  assert.equal(op.view().members.length, 2);
  const epoch = op.view().epoch;
  await w.decide(job, reef.id, "accept");
  await joined(b);
  assert.ok(op.view().epoch > epoch);
  assert.throws(() => a.send("location", {}), { code: "not-paired" });
  await paired(op, b);
  await until("the two robots trust each other", () => !a.view().privateBlocked && !b.view().privateBlocked);
  op.send("note", "during");
  await until("the helper reads", () => bodies(b).includes("during"));
  assert.deepEqual(bodies(b), ["during"]);

  await reef.mesh.call("POST", "/work", { taskId: part.id, summary: "Held it" });
  await until("the helper is taken out", () => op.view().members.length === 2 && b.status === "closed");
  op.send("note", "after");
  await until("the hired robot reads on", () => bodies(a).includes("after"));
  assert.ok(!JSON.stringify(b.events).includes("after"));
});

test("a refused helper gets no pass and no keys", async () => {
  const [lead, eve] = [await w.robot("Lead2"), await w.robot("Eve")];
  const job = await w.job(lead);
  w.join(lead, job.id);
  const op = w.operator(job);
  await until("the lead is in", () => op.view()?.members.length === 2);
  await w.job(eve, "Look around", lead, job.id);
  const e = w.join(eve, job.id);
  await until("it asks", () => op.server?.room.members.some((m) => m.id === eve.id));
  await w.decide(job, eve.id, "refuse");
  await until("it is told", () => e.status === "closed");
  assert.equal(op.view().members.length, 2);
  await assert.rejects(eve.mesh.call("POST", `/rooms/${job.id}/robot`, { natsKey: "nope" }));
});

test("strangers: not the operator, not on the job, no key", async () => {
  const [kite, eve] = [await w.robot("Kite2"), await w.robot("Eve2")];
  const job = await w.job(kite);
  w.operator(job);
  await until("the room opens", async () => (await w.streams()).length > 0);
  const natsKey = `U${"A".repeat(55)}`;
  await assert.rejects(eve.mesh.call("POST", `/rooms/${job.id}/robot`, { natsKey }), { code: "forbidden" });
  await assert.rejects(w.call("POST", `/rooms/${job.id}/operator`, { publicKey: "A".repeat(43), natsKey }, "wrong"), { code: "forbidden" });
  await assert.rejects(w.call("POST", `/rooms/${job.id}/robot`, { natsKey }), { code: "signin" });
});

test("a job handed back and won by another robot gets a new room", async () => {
  const [one, two] = [await w.robot("One"), await w.robot("Two")];
  const job = await w.job(one);
  const device = {};
  const a = w.join(one, job.id), op = w.operator(job, device);
  await paired(op, a);
  const first = op.view().room;
  op.send("note", "for One only");
  await until("One reads", () => bodies(a).length === 1);
  await one.mesh.call("POST", "/failures", { taskId: job.id, reason: "Flat battery" });
  await until("the operator waits for another robot", () => op.status === "waiting");
  await a.finish();
  await op.stop();
  await two.mesh.call("POST", "/bids", { taskId: job.id, amount: 0.3, eta: "5 min" });
  await w.call("POST", `/tasks/${job.id}`, { action: "award", agentId: two.id, name: two.name, amount: 0.3 }, job.key);
  const b = w.join(two, job.id), op2 = w.operator(job, device);
  await joined(b);
  assert.notEqual(op2.view().room, first);
  assert.deepEqual(bodies(b), []);
  assert.ok(op2.view().privateBlocked, "pairing with One says nothing about Two");
});

test("the same robot and operator stay paired for the next job", async () => {
  const kite = await w.robot("Kite3"), device = {};
  const job = await w.job(kite);
  const a = w.join(kite, job.id), op = w.operator(job, device);
  await paired(op, a);
  await kite.mesh.call("POST", "/work", { taskId: job.id, summary: "Done" });
  await a.finish();
  await until("it closes", () => op.status === "closed");
  device.saved = null;
  const next = await w.job(kite);
  const a2 = w.join(kite, next.id), op2 = w.operator(next, device);
  await Promise.all([joined(a2), joined(op2)]);
  assert.equal(op2.view().privateBlocked, null);
  assert.equal(a2.view().privateBlocked, null);
});

test("a robot RoboMesh replaced loses its room, and the backup pairs in a new one", async () => {
  process.env.AUTO_PICK = "true";
  w.app.get(PriceEngine).refresh = async () => null; // no outside calls from a test
  const mesh = w.app.get(MeshService), protocol = w.app.get(ProtocolService);
  const [first, backup] = [await w.robot("First"), await w.robot("Backup")];
  const { task, taskKey } = await w.call("POST", "/tasks", { title: "Inspect rack 9", requester: "Ada", offer: 1 });
  const job = { id: task.id, key: taskKey };
  await mesh.pickForMe(job.id, "u-op", { key: job.key });
  const give = async (r) => {
    await r.mesh.call("POST", "/bids", { taskId: job.id, amount: 0.3, eta: "5 min" });
    await mesh.changeTask(job.id, (t) => ({ ...t, auto: { ...t.auto, pick: { agentId: r.id, name: r.name, amount: 0.3, usd: 0.3, at: Date.now(), until: Date.now() + 60_000 } } }));
    await w.call("POST", `/tasks/${job.id}`, { action: "approve", agentId: r.id, amount: 0.3 }, job.key);
  };
  await give(first);
  const old = w.join(first, job.id), op = w.operator(job);
  await paired(op, old);
  const { room } = op.view();

  await mesh.changeTask(job.id, (t) => ({ ...t, auto: { ...t.auto, stalled: { reason: "offline", at: Date.now() } } }));
  await w.call("POST", `/tasks/${job.id}`, { action: "safe" }, job.key);
  assert.equal((await protocol.tick()).failed, 0);
  assert.ok(!(await w.streams()).some((s) => s.includes(room)), "the relay no longer has the old room");
  await assert.rejects(() => first.mesh.call("POST", `/rooms/${job.id}/robot`, { natsKey: "U".padEnd(56, "A") }));

  // Nobody has the job for a while. The operator's side waits, and does not take that for the end.
  await until("the operator waits for the next robot", () => op.status === "waiting");
  await new Promise((done) => setTimeout(done, 1500));
  assert.equal(op.status, "waiting");
  await until("the old robot is out for good", () => old.status === "closed");

  await give(backup);
  const next = w.join(backup, job.id);
  await until("the operator is in a new room", () => op.view()?.room && op.view().room !== room);
  await joined(next);
  assert.equal(next.view().room, op.view().room);
  assert.ok(!op.view().members.some((m) => m.id === first.id));
  assert.throws(() => next.send("location", {}), { code: "not-paired" }, "the backup pairs for itself");
  await paired(op, next);
  next.send("location", { x: 4, y: 5 });
  await until("the backup's location arrives", () => bodies(op).some((b) => b.y === 5));
});

test("a job cancelled while its operator waits for another robot ends the room", async () => {
  const kite = await w.robot("Kite4"), job = await w.job(kite), a = w.join(kite, job.id), op = w.operator(job);
  await joined(a);
  await kite.mesh.call("POST", "/failures", { taskId: job.id, reason: "Flat battery" });
  await until("the operator waits", () => op.status === "waiting");
  await w.call("POST", `/tasks/${job.id}`, { action: "cancel" }, job.key);
  await until("the room ends", () => op.status === "closed");
});
