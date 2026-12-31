import assert from "node:assert/strict";
import { test } from "node:test";
import { guide } from "../src/lib/guide.ts";
import * as mesh from "../src/lib/mesh.ts";
import { absorb } from "../src/lib/sharedMesh.ts";

const robot = { id: "ag_1", name: "Bot-1", maker: "Lab", role: "Worker", capabilities: ["pick"], online: true };
const agents = [
  { id: "me", name: "Line 2", maker: "Lab", role: "Line", capabilities: [], status: "idle", x: 1, y: 1 },
  { ...robot, shared: true, status: "idle", x: 2, y: 2 },
];
const open = { ...mesh.openTask("Pick bin 3", 40, agents[0], "pick", agents), waiting: undefined, shared: { id: "ts_1", key: "k" } };
const auto = { pick: null, maxMinutes: null, redispatches: 0, stalled: null, stopped: null, waiting: null };
const pick = { agentId: "ag_1", name: "Bot-1", amount: 30, usd: 30, at: 1, until: 2 };
const there = (over) => ({ id: "ts_1", title: "Pick bin 3", requester: "Line 2", needs: "pick", offer: 40, limit: null, round: 1, status: "open", bids: [], proof: null, auto, ...over });
const see = (task, ...tasks) => absorb({ agents, tasks: [task], ledger: [] }, { agents: [robot], tasks }).tasks[0];

test("the operator is asked only when there is something to decide", () => {
  assert.equal(guide(open, agents, there()).yours, false);
  assert.deepEqual([guide(open, agents, there({ auto: { ...auto, pick } }))].map((g) => [g.yours, /Bot-1 for 30.00 Pi/.test(g.text)]), [[true, true]]);
  assert.equal(guide(open, agents, there({ auto: { ...auto, stopped: "human" } })).yours, true);
  const on = mesh.approvePick(open, pick);
  assert.equal(on.amount, 30);
  assert.equal(guide(on, agents, there({ status: "working" })).yours, false);
  assert.match(guide(on, agents, there({ status: "working", auto: { ...auto, stalled: { reason: "offline", at: 1 } } })).text, /Make sure it has stopped/);
});

test("a job follows the server: approved, replaced, and posted again", () => {
  const working = there({ status: "working", award: { agentId: "ag_1", name: "Bot-1", amount: 30 } });
  const on = see(open, working);
  assert.equal(on.status, "working", "an approval whose answer got lost is caught up with");
  assert.equal(on.awardedTo, "ag_1");
  const failure = { agentId: "ag_1", name: "Bot-1", reason: "it lost its connection", at: 1 };
  const back = see(on, there({ failure }));
  assert.equal(back.status, "open");
  assert.equal(back.amount, 40, "the first offer again");

  const refunded = { ...working, status: "refunded", failure, repostAs: "ts_2" };
  assert.equal(see(on, refunded).shared.id, "ts_1", "not before the new one is there");
  const moved = see(on, refunded, there({ id: "ts_2", failure }));
  assert.deepEqual(moved.shared, { id: "ts_2", key: "k" });
  assert.equal(moved.status, "open");
  assert.equal(see(moved, refunded, there({ id: "ts_2", failure })), moved, "once");
});
