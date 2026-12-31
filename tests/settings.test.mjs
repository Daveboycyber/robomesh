/** The operator's own limits, and the dashboard's view of jobs. */
import assert from "node:assert/strict";
import { test } from "node:test";
import { ago } from "../src/lib/ago.ts";
import { doingNow } from "../src/lib/jobs.ts";
import { readRoute, link } from "../src/lib/route.ts";
import { clean, DEFAULTS, overLimit, promised, spent, startOfDay } from "../src/lib/settings.ts";

const now = new Date(2026, 11, 30, 15).getTime();
const job = (amount, at, more = {}) => ({ id: `${amount}-${at}`, title: "Lift", amount, status: "working", awardedTo: "kite", createdAt: at, bids: [], history: [{ type: "award", at }], ...more });

test("a job past the limit for one job, or for the day, is stopped", () => {
  const s = { ...DEFAULTS, perJob: 5, perDay: 8 }, tasks = [job(4, now - 3_600_000), job(100, now - 86_400_000)];
  assert.equal(overLimit(s, 4, tasks, now), undefined, "exactly at the daily limit is allowed");
  assert.match(overLimit(s, 5.5, [], now), /one job/);
  assert.match(overLimit(s, 4.01, tasks, now), /a day/);
  assert.equal(overLimit(DEFAULTS, 1e6, tasks, now), undefined, "no limits unless they are set");
  assert.match(overLimit({ ...DEFAULTS, paused: true }, 0.1, [], now), /paused/);
});

test("work that was called off or refunded does not use up the day", () => {
  const at = now - 1000;
  const tasks = [job(1, at), job(2, at, { status: "cancelled" }), job(3, at, { status: "refunded" }), job(4, at, { status: "verified", settlement: { state: "refunded" } }), job(5, at, { awardedTo: undefined, status: "open" })];
  assert.equal(promised(tasks, startOfDay(now)), 1);
  assert.equal(promised([job(2, now - 86_400_000, { history: [{ type: "award", at: now - 86_400_000 }, { type: "award", at }] })], startOfDay(now)), 2, "counted when it was last given out");
});

test("saved settings that make no sense fall back to safe ones", () => {
  for (const raw of [null, 7, "x", {}, { perJob: "5", perDay: -1, paused: "yes", narrow: 1, theme: "pink" }]) assert.deepEqual(clean(raw), DEFAULTS);
  const mine = { perJob: 2, perDay: 9, paused: true, notify: true, narrow: true, theme: "device" };
  assert.deepEqual(clean(mine), mine);
  assert.deepEqual(clean({ ...mine, offer: 1.5, requester: "kite" }), mine, "settings that no longer exist are dropped");
});

test("practice money is never counted as paid", () => {
  const { real, practice, count } = spent([{ pi: 1, at: now }, { pi: 2, at: now, simulated: true }, { pi: 9, at: now - 10_000 }], now - 1000);
  assert.deepEqual([real, practice, count], [1, 2, 2]);
});

test("addresses open the right screen, and a bad one opens the live map", () => {
  assert.deepEqual(readRoute(link("jobs", "a/b c")), { view: "jobs", id: "a/b c" });
  assert.deepEqual(readRoute("/app/settings"), { view: "settings", id: null });
  for (const bad of ["/app", "/app/", "/app/nope", "/app/constructor"]) assert.deepEqual(readRoute(bad), { view: "map", id: null });
  assert.deepEqual(readRoute("/app/robots/%E0%A4%A"), { view: "robots", id: null });
  assert.deepEqual([ago(now - 5000, now), ago(now - 120_000, now), ago(now - 86_400_000, now)], ["just now", "2 minutes ago", "yesterday"]);
});

test("a robot's row says which job it is on, and its latest word", () => {
  const kite = { id: "kite", name: "Kite-3", status: "working" }, task = job(1, now, { id: "t1", history: [{ type: "award", at: now }] });
  assert.deepEqual(doingNow(kite, [task]), { task, text: "Started", at: now });
  assert.equal(doingNow(kite, [task], { t1: { "Kite-3": { text: "At x 3, y 2", at: now + 1 } } }).text, "At x 3, y 2");
  assert.equal(doingNow(kite, [task], { t1: { "Atlas-7": { text: "Hello", at: now } } }).text, "Started", "never another robot's words");
  const open = { ...task, status: "open", awardedTo: undefined, bids: [{ agentId: "kite", amount: 0.9, active: true }] };
  assert.match(doingNow(kite, [open]).text, /0\.90 Pi/);
  assert.match(doingNow(kite, [{ ...open, bids: [], waiting: [{ agentId: "kite" }] }]).text, /price/);
  const helped = { ...task, awardedTo: "atlas", part: { title: "Carry the ladder", agentId: "kite", state: "working" } };
  assert.match(doingNow(kite, [helped]).text, /Carry the ladder/);
  assert.equal(doingNow(kite, []), null);
  assert.equal(doingNow({ ...kite, status: "offline" }, [task]), null);
});
