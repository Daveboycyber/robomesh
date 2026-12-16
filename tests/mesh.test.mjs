import assert from "node:assert/strict";
import { test } from "node:test";
import * as mesh from "../src/lib/mesh.ts";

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
