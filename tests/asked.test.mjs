import assert from "node:assert/strict";
import { test } from "node:test";
import { seedAgents } from "../src/data/seed.ts";
import * as mesh from "../src/lib/mesh.ts";

test("the new job page lists the same robots that are then asked", () => {
  const atlas = seedAgents.find((a) => a.id === "atlas");
  const live = { ...seedAgents[1], id: "ag_live", name: "Live", shared: true, status: "idle" };
  const agents = [...seedAgents, live, { ...live, id: "ag_away", name: "Away", status: "offline" }];
  for (const need of ["", "inspect", "aerial", "navigate-indoor", "nobody-has-this"]) {
    const ids = mesh.asked(agents, atlas, need).map((a) => a.id);
    assert.deepEqual(mesh.openTask("Job", 1, atlas, need, agents).waiting?.map((w) => w.agentId) ?? [], ids);
    assert.ok(!ids.includes("atlas") && !ids.includes("ag_away"));
    assert.ok(ids.filter((id) => id !== "ag_live").length <= 3);
  }
  assert.ok(mesh.asked(agents, atlas).some((a) => a.id === "ag_live"));
});
