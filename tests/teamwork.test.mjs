import assert from "node:assert/strict";
import { test } from "node:test";
import { seedAgents } from "../src/data/seed.ts";
import { guidedExample } from "../src/lib/example.ts";
import * as mesh from "../src/lib/mesh.ts";
import * as simulate from "../src/lib/simulate.ts";
import * as teamwork from "../src/lib/teamwork.ts";

const idle = seedAgents.map((a) => ({ ...a, status: "idle" }));
const begun = () => teamwork.begin(mesh.award(guidedExample(), "forge", idle), idle, 1000);

test("the winner hires another robot, which must finish before the job is reported", () => {
  const task = begun();
  assert.equal(task.part.state, "working");
  assert.ok(!["forge", "atlas"].includes(task.part.agentId), "not itself, and not whoever posted the job");
  assert.ok(task.part.amount < task.amount);
  assert.equal(simulate.report(task, idle), task, "no report while a part is open");
  assert.equal(teamwork.advance(task, idle, 1001), task);
  const ready = teamwork.advance(task, idle, task.part.doneAt);
  assert.equal(ready.part.state, "done");
  assert.equal(simulate.report(ready, idle).status, "verified");
  assert.equal(mesh.withStatus(idle, [task]).find((a) => a.id === task.part.agentId).status, "working");
});

test("places, observations and learning samples follow the job", () => {
  const task = begun();
  assert.equal(teamwork.sharedBy([task]).places[0].name, "Dock 4");
  assert.equal(teamwork.sharedBy([task]).observations.length, 0);
  const done = simulate.report(teamwork.advance(task, idle, task.part.doneAt), idle);
  const all = teamwork.sharedBy([done]);
  assert.equal(all.observations[0].placeId, all.places[0].id);
  assert.equal(all.learning[0].title, task.title);
  const again = teamwork.sharedBy([mesh.reopen(done, idle)]);
  assert.deepEqual([again.places, again.observations, again.learning], [[], [], []]);
});

test("a hired robot that leaves does not hold up the job", () => {
  const task = begun();
  const without = idle.filter((a) => a.id !== task.part.agentId);
  const next = teamwork.advance(task, without, 1001);
  assert.equal(next.part.state, "dropped");
  assert.equal(simulate.report(next, without).status, "verified");
});

test("real agents are left to hire for themselves", () => {
  const real = idle.map((a) => (a.id === "forge" ? { ...a, shared: true } : a));
  const won = mesh.award(guidedExample(), "forge", real);
  assert.equal(teamwork.begin(won, real), won);
});
