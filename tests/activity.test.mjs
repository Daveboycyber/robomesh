import assert from "node:assert/strict";
import { test } from "node:test";
import { arrange, KIND, robotOf } from "../src/lib/events.ts";
import { happenings } from "../src/lib/jobs.ts";

const agents = [{ id: "kite", name: "Kite-3" }, { id: "forge", name: "Forge" }, { id: "atlas", name: "Atlas-7" }];
const task = { id: "t1", title: "Carry boxes", requester: "Atlas-7", awardedTo: "forge" };
const items = [
  { id: "c", taskId: "t1", title: "Carry boxes", type: "award", message: "Awarded to Forge", at: 3 },
  { id: "b", taskId: "t2", title: "Scan plot", type: "bid", message: "Kite-3 bid 0.80 Pi", at: 2 },
  { id: "a", taskId: "t1", title: "Carry boxes", type: "opened", message: "Task opened at 1.00 Pi", at: 1 },
];
const ids = (over) => arrange(items, { words: "", type: "all", job: "all", by: "when", up: false, ...over }).map((h) => h.id).join("");

test("activity is searched, filtered and sorted", () => {
  assert.equal(ids(), "cba");
  assert.equal(ids({ up: true }), "abc");
  assert.equal(ids({ words: "KITE" }), "b");
  assert.equal(ids({ type: "Chosen" }), "c");
  assert.equal(ids({ job: "t1" }), "ca");
  assert.equal(ids({ by: "job", up: true }), "cab");
  assert.equal(ids({ by: "type", up: true }), "cab", "Chosen, Posted, Price");
  assert.equal(items.map((h) => h.id).join(""), "cba", "the list itself is not changed");
});

test("things from the same moment keep their order", () => {
  const history = ["opened", "award", "team"].map((type, i) => ({ id: `${i}`, at: 5, type, message: type, round: 1 }));
  assert.deepEqual(happenings([{ ...task, history }]).map((h) => h.type), ["team", "award", "opened"]);
});

test("an event shows the robot it names first, or the one on the job", () => {
  assert.equal(robotOf({ message: "Kite-3 hired Forge for 0.14 Pi" }, task, agents).id, "kite");
  assert.equal(robotOf({ message: "Work accepted" }, task, agents).id, "forge");
  assert.equal(robotOf({ message: "Task opened" }, { ...task, awardedTo: undefined }, agents).id, "atlas");
  for (const k of Object.values(KIND)) assert.ok(k.title && k.means && k.icon);
});
