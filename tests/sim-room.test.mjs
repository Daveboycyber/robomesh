import assert from "node:assert/strict";
import { test } from "node:test";
import { seedAgents } from "../src/data/seed.ts";
import { guidedExample } from "../src/lib/example.ts";
import { hasRoom } from "../src/lib/hasRoom.ts";
import * as mesh from "../src/lib/mesh.ts";
import { SimRoom } from "../src/lib/simRoom.ts";
import * as teamwork from "../src/lib/teamwork.ts";

const idle = seedAgents.map((a) => ({ ...a, status: "idle" }));

test("a practice room goes from joining to closing, and keeps the real room's rules", async () => {
  let now = 1000;
  const aerial = { ...guidedExample(), id: "air-1", title: "Survey the roof from the air", amount: 2 };
  const task = teamwork.begin(mesh.award(aerial, "forge", idle), idle, now), helper = task.part.agentId;
  assert.ok(hasRoom(task, idle, false), "needs no relay");
  const room = new SimRoom(task, () => now), view = () => room.read().view;
  const pass = (ms) => { now += ms; room.tick(); };
  const places = () => view().messages.filter((m) => m.kind === "location").length;
  pass(2000);
  assert.equal(room.read().simulated, true);
  assert.equal(view().members.length, 2);
  pass(5000);
  assert.equal(places(), 0, "no location before pairing");
  assert.equal(room.pair("forge", "wrong"), false);
  assert.ok(room.read().trouble);
  assert.equal(room.pair("forge", room.read().simCodes.forge.toLowerCase()), true);
  pass(5000);
  assert.equal(places(), 1);
  assert.equal(room.read().server.room.members[0].id, helper);
  const before = view().epoch;
  await room.decide(helper, "accept");
  assert.equal(view().epoch, before + 1, "letting a helper in changes the keys");
  pass(5000);
  assert.equal(places(), 1, "nor while the helper is unpaired");
  room.say("Mind the door");
  pass(2000);
  assert.match(view().messages.at(-1).body, /Received: Mind the door/);
  room.follow({ ...task, part: { ...task.part, state: "done" } });
  pass(500);
  assert.equal(view().members.length, 2, "a helper leaves when its part is done");
  room.follow({ ...task, status: "verified" });
  pass(500);
  assert.equal(room.read().status, "closed");
});

test("a job for a connected robot never gets a practice room", () => {
  const task = { ...guidedExample(), status: "working", awardedTo: "ag_1", shared: { id: "ts_1", key: "k" } };
  const real = { ...seedAgents[0], id: "ag_1", shared: true, record: { signed: true } };
  assert.equal(hasRoom(task, [real], true), true);
  assert.equal(hasRoom(task, [real], false), false);
  assert.equal(teamwork.begin(task, [real]).place, undefined);
});
