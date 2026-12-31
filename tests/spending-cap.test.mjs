import test from "node:test";
import assert from "node:assert/strict";
import { SpendingCapGuard } from "../server/protocol/spending-cap.ts";
import { agreed } from "../server/protocol/price.ts";
import { judge } from "../server/protocol/sla.ts";
import { MemoryStore } from "../server/store/memory.store.ts";

const MIN = 60_000, HOUR = 60 * MIN;
const guardWith = (caps, store = new MemoryStore()) => new SpendingCapGuard(store, { maxPerTaskUsd: 50, maxPerHourUsd: 200, maxPerRobotDayUsd: 500, ...caps });
/** Reserve $50 for as many new robots as fit, and say how many did. */
const fill = async (guard, at, tries = 6) => {
  let n = 0;
  for (let i = 0; i < tries; i++) if ((await guard.reserve("op", `new-${at}-${i}`, 50, at)).allowed) n++;
  return n;
};

test("reserves within caps and resets after 1h window", async () => {
  const guard = guardWith({ maxPerHourUsd: 100 });
  assert.equal((await guard.reserve("op-1", "r-1", 50, 0)).allowed, true);
  assert.equal((await guard.reserve("op-1", "r-1", 50, 1000)).allowed, true);
  assert.equal((await guard.reserve("op-1", "r-1", 10, 2000)).allowed, false);
  assert.equal((await guard.reserve("op-1", "r-1", 50, HOUR + 1)).allowed, true, "the first one has left the hour");
  assert.equal((await guard.reserve("op-1", "r-1", 50, HOUR + 2)).allowed, false, "the second has not");
});

test("release() frees refunded amount", async () => {
  const guard = guardWith({ maxPerHourUsd: 60 });
  const { spend } = await guard.reserve("op-1", "r-1", 50, 0);
  assert.equal((await guard.reserve("op-1", "r-1", 20, 100)).allowed, false);
  await guard.release(spend);
  assert.equal((await guard.reserve("op-1", "r-1", 20, 200)).allowed, true);
});

test("a refund frees its own job's money, never a newer job's", async () => {
  // An old job, already out of the hour, is refunded while four newer ones fill it.
  const late = guardWith();
  const old = await late.reserve("op", "a", 50, 0);
  assert.equal(await fill(late, 2 * HOUR), 4);
  await late.release(old.spend);
  assert.equal(await fill(late, 2 * HOUR + MIN), 0);

  // The refunded job is the oldest of four in the hour.
  const guard = guardWith();
  const first = await guard.reserve("op", "a", 50, 0);
  assert.equal(await fill(guard, 59 * MIN, 3), 3);
  await guard.release(first.spend);
  assert.equal(await fill(guard, 61 * MIN), 1, "$150 is still live, so only $50 fits");
});

test("the same refund twice frees the money once", async () => {
  const guard = guardWith();
  const first = await guard.reserve("op", "a", 50, 0);
  assert.equal(await fill(guard, 0), 3);
  await guard.release(first.spend);
  await guard.release(first.spend);
  assert.equal(await fill(guard, 1), 1);
});

test("copies of the server share one limit, also at the same moment", async () => {
  const store = new MemoryStore();
  const guards = [guardWith({}, store), guardWith({}, store)];
  const results = await Promise.all(Array.from({ length: 8 }, (_, i) => guards[i % 2].reserve("op", `r-${i}`, 50, 0)));
  assert.equal(results.filter((r) => r.allowed).length, 4);
});

test("a robot has its own daily limit, and a refusal there costs the operator nothing", async () => {
  const guard = guardWith();
  for (let i = 0; i < 10; i++) assert.equal((await guard.reserve(`op-${i}`, "r", 50, i)).allowed, true);
  const refused = await guard.reserve("op", "r", 50, 20);
  assert.equal(refused.allowed, false);
  assert.match(refused.reason, /this robot/);
  assert.equal(await fill(guard, 21), 4, "the operator's whole hour is still free");
  assert.equal((await guard.reserve("op-0", "r", 50, 24 * HOUR + 1)).allowed, true);
});

test("amounts are exact, and impossible ones are refused", async () => {
  const guard = guardWith({ maxPerHourUsd: 0.3 });
  assert.equal((await guard.reserve("op", "r", 0.1, 0)).allowed, true);
  assert.equal((await guard.reserve("op", "r", 0.2, 0)).allowed, true);
  for (const bad of [0, -1, NaN, Infinity, 50.01]) assert.equal((await guard.reserve("op-2", "r", bad, 0)).allowed, false, String(bad));
});

test("time counts from the approval, not from the pick", async () => {
  const guard = guardWith({ maxPerHourUsd: 50 });
  const { spend } = await guard.reserve("op", "a", 50, 0);
  await guard.confirm(spend, 10 * MIN);
  assert.equal(await fill(guard, 65 * MIN), 0);
  assert.equal(await fill(guard, 71 * MIN), 1);
});

test("a price needs two sources that agree", () => {
  const p = (...prices) => agreed(prices.map((usd, i) => ({ name: `s${i}`, usd })));
  assert.equal(p(0.05), null);
  assert.equal(p(0.05, 0.08), null, "they disagree, and neither is right for sure");
  assert.equal(p(0.05, NaN), null);
  assert.ok(Math.abs(p(0.05, 0.051).usd - 0.0505) < 1e-9);
  assert.deepEqual(p(0.05, 0.051, 5).from, ["s0", "s1"], "the odd one out is dropped");
});

test("a robot is offline only after 90 seconds and three missed pings", () => {
  const run = (seenAt, checks, deadline = null) => {
    let state = { missed: 0, checkedAt: 0 };
    return checks.map((s) => { const r = judge({ seen: seenAt(s) * 1000, ...state, deadline }, s * 1000); state = r; return r.verdict; });
  };
  assert.deepEqual(run(() => 0, [30, 60, 90]), ["grace", "grace", "offline"]);
  assert.deepEqual(run((s) => (s > 70 ? 70 : 0), [30, 60, 90, 120]), ["grace", "grace", "ok", "grace"], "a short drop costs nothing");
  assert.deepEqual(run(() => 0, [300]), ["grace"], "one look after a long gap in checking is not enough");
  assert.deepEqual(run((s) => s, [30, 61], 60_000), ["ok", "late"], "a deadline counts even for a robot that answers");
});
