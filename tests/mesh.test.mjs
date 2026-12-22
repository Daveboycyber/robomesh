import assert from "node:assert/strict";
import { test } from "node:test";
import * as mesh from "../src/lib/mesh.ts";
import { absorb } from "../src/lib/sharedMesh.ts";

const agent = (id, over = {}) => ({ id, name: id, maker: "m", role: "r", capabilities: ["lift"], status: "idle", x: 1, y: 1, ...over });
const team = () => [agent("ask"), agent("a"), agent("b"), agent("c", { capabilities: ["aerial"] })];
const opened = (agents, need = "") => mesh.openTask("Job", 1, agents[0], need, agents, 0);
const active = (t) => t.bids.filter((b) => b.active);

test("bids arrive over time, and every free agent answers", () => {
  const agents = team(), task = opened(agents);
  assert.equal(active(task).length, 0);
  assert.equal(active(mesh.tick(task, agents, 1300)).length, 1);
  const done = mesh.tick(task, agents, 5000);
  assert.equal(active(done).length, 3);
  assert.equal(done.waiting, undefined);
});

test("busy or offline agents time out, and asking again works once they are back", () => {
  const agents = team().map((a) => (a.id === "c" ? { ...a, status: "offline" } : a));
  const task = opened(agents, "aerial");
  assert.equal(mesh.tick(task, agents, 3000), task);
  const over = mesh.tick(task, agents, mesh.REPLY_WINDOW_MS);
  assert.equal(active(over).length, 0);
  assert.match(over.history.at(-1).message, /offline/);
  const back = team();
  assert.equal(active(mesh.tick(mesh.askAgain(over, back, 0), back, 5000)).length, 1);
});

test("an agent that drops out before answering is not given a bid", () => {
  const agents = team(), task = opened(agents, "aerial");
  const gone = agents.map((a) => (a.id === "c" ? { ...a, status: "offline" } : a));
  assert.equal(active(mesh.tick(task, gone, mesh.REPLY_WINDOW_MS)).length, 0);
});

test("rounds stop at five for both kinds of haggling", () => {
  const agents = team();
  let task = mesh.tick(opened(agents), agents, 5000);
  for (let i = 0; i < 9; i++) task = i % 2 ? mesh.requestBetter(task, agents) : mesh.counterOffer(task, 5, agents);
  assert.equal(task.round, mesh.MAX_ROUNDS);
});

test("when everyone withdraws the task stays open", () => {
  const agents = team();
  const task = mesh.counterOffer(mesh.tick(opened(agents), agents, 5000), 0.1, agents);
  assert.equal(active(task).length, 0);
  assert.equal(mesh.isOpen(task), true);
});

test("a dropped winner can be replaced at the original offer", () => {
  const agents = team();
  const task = mesh.award(mesh.tick(opened(agents), agents, 5000), "a", agents);
  assert.equal(mesh.withStatus(agents, [task])[1].status, "working");
  const offline = agents.map((a) => (a.id === "a" ? { ...a, status: "offline" } : a));
  const again = mesh.reopen(mesh.dropAgent(task, offline[1]), offline, 0);
  assert.equal(again.amount, 1);
  assert.ok(!active(mesh.tick(again, offline, 6000)).some((b) => b.agentId === "a"));
});

test("statuses return to idle when a task is cancelled", () => {
  const agents = team(), task = mesh.tick(opened(agents), agents, 5000);
  assert.equal(mesh.withStatus(agents, [task])[1].status, "negotiating");
  assert.ok(mesh.withStatus(agents, [mesh.cancel(task)]).every((a) => a.status === "idle"));
});

test("amounts are read forgivingly and refused clearly", () => {
  assert.deepEqual(mesh.parsePi(" 0,8 "), { value: 0.8 });
  for (const bad of ["", "abc", "0", "-1", "0.01", "10001", "Infinity"]) assert.ok("error" in mesh.parsePi(bad), bad);
});

const live = (id) => agent(id, { shared: true, capabilities: ["lift"] });
const news = (task, over = {}) => ({
  agents: [{ id: "s", name: "Sam", maker: "m", role: "r", capabilities: ["lift"], online: true }],
  tasks: [{ id: "ts", status: "open", round: 1, proof: null, bids: [{ agentId: "s", amount: 0.7, eta: "5 min", round: 1, at: 100 }], ...over }],
});

test("bids from the shared mesh arrive once, and respect a counter-offer", () => {
  const agents = [...team(), live("s")];
  const task = { ...mesh.tick(opened(agents), agents, 5000), shared: { id: "ts", key: "k" } };
  const once = absorb({ agents, tasks: [task], ledger: [] }, news());
  assert.equal(active(once.tasks[0]).find((b) => b.agentId === "s").amount, 0.7);
  assert.equal(absorb(once, news()), once);
  const countered = mesh.counterOffer(once.tasks[0], 0.6, agents);
  const stale = absorb({ ...once, tasks: [countered] }, news());
  assert.ok(!active(stale.tasks[0]).some((b) => b.agentId === "s"));
  const lower = absorb(stale, news(null, { bids: [{ agentId: "s", amount: 0.6, eta: "5 min", round: 2, at: 200 }] }));
  assert.equal(active(lower.tasks[0]).find((b) => b.agentId === "s").amount, 0.6);
});

test("a report moves the job on, and a lost agent is shown offline while it holds one", () => {
  const agents = [...team(), live("s")];
  const base = { ...opened(agents), shared: { id: "ts", key: "k" }, status: "working", awardedTo: "s" };
  const gone = absorb({ agents, tasks: [base], ledger: [] }, { agents: [], tasks: [] });
  assert.equal(gone.agents.find((a) => a.id === "s").status, "offline");
  const done = absorb({ agents, tasks: [base], ledger: [] }, news(null, { status: "verified", proof: { summary: "ok", at: 1, by: "agent" } }));
  assert.equal(done.tasks[0].status, "verified");
  const idle = absorb({ agents, tasks: [], ledger: [] }, { agents: [], tasks: [] });
  assert.ok(!idle.agents.some((a) => a.id === "s"));
});

test("work is confirmed before it is settled, and can be sent back", () => {
  const agents = team();
  const won = mesh.award(mesh.tick(opened(agents), agents, 5000), "a", agents);
  const done = mesh.confirmDone(won, "", agents);
  assert.equal(done.status, "verified");
  assert.equal(done.proof.by, "operator");
  const back = mesh.reopen(done, agents, 0);
  assert.equal(back.status, "open");
  assert.equal(back.proof, undefined);
});

test("a shared-mesh settlement joins the local ledger once", () => {
  const agents = [{ id: "s", name: "Sam", maker: "m", role: "r", capabilities: ["lift"], online: true }];
  const entry = { id: "le_ts_1", text: "Sam settled “Inspect”", pi: 2, at: 1, taskId: "ts_1", splits: [{ role: "physical", label: "Sam", pi: 1.55 }] };
  const demo = { agents, tasks: [], ledger: [{ id: "local", text: "seed", pi: 0.1, at: 0 }] };
  const once = absorb(demo, { agents: [], tasks: [], ledger: [entry] });
  assert.equal(once.ledger[0].id, "le_ts_1");
  assert.equal(absorb(once, { agents: [], tasks: [], ledger: [entry] }), once);
});
