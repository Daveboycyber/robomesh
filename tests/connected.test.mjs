import assert from "node:assert/strict";
import { test } from "node:test";
import { connectedRobots, withConnected } from "../src/data/connected.ts";
import { seedAgents } from "../src/data/seed.ts";
import * as mesh from "../src/lib/mesh.ts";
import { absorb } from "../src/lib/sharedMesh.ts";

const ID = "ag_45250172c309";
const card = { id: ID, name: "Turtle-1", maker: "ROS 2", role: "Mobile robot (turtlesim)", capabilities: ["navigate-indoor", "deliver"], online: true,
  reputation: { score: 75, jobs: 0 }, badges: { signed: true, ownerVerified: true, makerVerified: false } };
const demo = { agents: withConnected(seedAgents), tasks: [], ledger: [] };
const turtle = (d) => d.agents.filter((a) => a.id === ID);

test("Turtle-1 is always in the app, and the shared mesh says when it is online", () => {
  assert.equal(withConnected(demo.agents), demo.agents, "added once");
  assert.equal(turtle(demo)[0].status, "offline");
  const on = absorb(demo, { agents: [card], tasks: [] });
  assert.equal(turtle(on).length, 1);
  assert.equal(turtle(on)[0].status, "idle");
  assert.equal(turtle(on)[0].record.score, 75);
  const away = absorb(on, { agents: [], tasks: [] });
  assert.equal(turtle(away)[0].status, "offline", "still listed once the mesh drops it");
});

test("a job is not sent to Turtle-1 while it is away", () => {
  const asked = (agents) => mesh.matching(agents, "atlas", "deliver").some((a) => a.id === ID);
  assert.equal(asked(demo.agents), false);
  const online = demo.agents.map((a) => (connectedRobots.some((r) => r.id === a.id) ? { ...a, status: "idle" } : a));
  assert.equal(asked(online), true);
});
