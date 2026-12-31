import assert from "node:assert/strict";
import { createHash, createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { cancelIsGenuine, runAgent } from "../connectors/lib/mesh-agent.mjs";
import { createApp } from "../server/app.ts";
import { MeshService } from "../server/mesh/mesh.service.ts";

// The real NestJS app over real HTTP. Pi, the price sites and the clock are faked.
const realFetch = globalThis.fetch, realNow = Date.now;
const sha = (s) => createHash("sha256").update(s).digest("hex");
const CRON = "cron-".padEnd(32, "y"), SEC = 1000, MIN = 60_000;
let app, base, shift = 0;
Date.now = () => realNow() + shift;

const pi = { users: { op: "u-op", other: "u-other" }, payments: new Map() };
const prices = { coingecko: 1, coinpaprika: 1, coinlore: 1 };
globalThis.fetch = async (url, { method = "GET", headers = {}, body } = {}) => {
  url = String(url);
  if (url.startsWith(base)) return realFetch(url, { method, headers, body });
  const price = (name, make) => (prices[name] === null ? new Response("down", { status: 503 }) : Response.json(make(prices[name])));
  if (url.includes("coingecko")) return price("coingecko", (usd) => ({ "pi-network": { usd, last_updated_at: Math.floor(Date.now() / 1000) } }));
  if (url.includes("coinpaprika")) return price("coinpaprika", (usd) => ({ last_updated: new Date(Date.now()).toISOString(), quotes: { USD: { price: usd } } }));
  if (url.includes("coinlore")) return price("coinlore", (usd) => [{ symbol: "PI", price_usd: String(usd) }]);
  assert.ok(url.startsWith("https://api.minepi.com/v2/"), url);
  const path = url.slice("https://api.minepi.com/v2".length);
  if (path === "/me") {
    const who = headers.Authorization?.slice(7);
    return pi.users[who] ? Response.json({ uid: pi.users[who], username: who }) : new Response("no", { status: 401 });
  }
  const [id, action] = path.split("/payments/")[1].split("/");
  const p = pi.payments.get(id);
  if (method === "POST" && action === "complete") { p.status.developer_completed = true; p.transaction = { txid: JSON.parse(body).txid }; }
  else if (method === "POST") p.status.developer_approved = true;
  return Response.json(p);
};

before(async () => {
  Object.assign(process.env, {
    PI_NETWORK_API_KEY: "test-key", PAYMENTS_LIVE: "true", MESH_SIGNING_KEY: randomBytes(32).toString("base64url"), CRON_SECRET: CRON, AUTO_PICK: "true",
  });
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
});
after(() => app.close());
// A new day for each test, so that limits and agents from the last one are gone.
beforeEach(async () => { shift += 26 * 3600 * SEC; Object.assign(prices, { coingecko: 1, coinpaprika: 1, coinlore: 1 }); await tick(); });

async function call(method, path, body, auth, extra = {}) {
  const text = body === undefined ? undefined : JSON.stringify(body);
  const response = await realFetch(`${base}/api/${path}`, {
    method, body: text, headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${auth}` } : {}), ...extra },
  });
  return { status: response.status, ...(await response.json()) };
}
const tick = () => call("GET", "cron/protocol", undefined, CRON);

async function robot(kind = "software", over = {}) {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  let token;
  const send = (method, path, body) => {
    const t = Date.now(), text = body === undefined ? "" : JSON.stringify(body);
    const sig = sign(null, Buffer.from(["robomesh/1", method, `/api/${path}`, t, sha(text)].join("\n")), privateKey).toString("base64url");
    return call(method, path, body, token, { "RoboMesh-Signature": `t=${t}, sig=${sig}` });
  };
  const name = `Bot-${randomBytes(3).toString("hex")}`;
  const joined = await send("POST", "agents", { name, maker: "Lab", role: "Worker", capabilities: ["pick"], publicKey: publicKey.export({ format: "jwk" }).x, ...(kind ? { kind } : {}), ...over });
  token = joined.agentToken;
  return { id: joined.agent.id, name, send, seen: () => send("GET", "agents/me"), bid: (id, amount) => send("POST", "bids", { taskId: id, amount, eta: "2 min" }) };
}
async function job({ offer = 40, minutes, user = "op", auto = true } = {}) {
  const { task, taskKey } = await call("POST", "tasks", { title: "Pick bin 3", requester: `Line ${randomBytes(2).toString("hex")}`, offer, needs: "pick" });
  const on = () => call("POST", `tasks/${task.id}/auto`, { key: taskKey, ...(minutes ? { maxMinutes: minutes } : {}) }, user);
  if (auto) assert.equal((await on()).status, 200);
  return { id: task.id, key: taskKey, on, act: (body) => call("POST", `tasks/${task.id}`, body, taskKey) };
}
const at = async (id) => (await call("GET", "mesh")).tasks.find((t) => t.id === id);
const full = (id) => app.get(MeshService).task(id);
/** Let time pass in steps of 30 seconds, with the worker running and these robots calling in. */
async function pass(ms, ...alive) {
  for (let t = 0; t < ms; t += 30 * SEC) { shift += 30 * SEC; for (const r of alive) await r.seen(); await tick(); }
}
async function working(kind, options = {}) {
  const r = await robot(kind), j = await job(options);
  await r.bid(j.id, 30);
  await pass(30 * SEC, r);
  const { pick } = (await at(j.id)).auto;
  assert.equal((await j.act({ action: "approve", agentId: pick.agentId, amount: pick.amount })).status, 200);
  return { r, j };
}

test("it needs Pi sign-in, the job's key and a trusted price", async () => {
  const j = await job({ auto: false });
  assert.equal((await call("POST", `tasks/${j.id}/auto`, { key: j.key })).code, "signin");
  assert.equal((await call("POST", `tasks/${j.id}/auto`, { key: "wrong" }, "op")).code, "forbidden");
  assert.equal((await call("GET", "cron/protocol")).code, "forbidden");
  assert.equal((await j.on()).status, 200);
  const seen = await at(j.id);
  assert.equal(JSON.stringify(seen).includes(sha("u-op")), false, "who the operator is stays private");
  assert.equal((await call("GET", "readiness")).autoPick.ready, true);
  shift += 11 * MIN;
  assert.equal((await call("GET", "readiness")).autoPick.ready, false, "the worker stopped, so the price is old");
  assert.equal((await (await job({ auto: false })).on()).code, "config");
});

test("the best usable bid is picked, and the robot starts only once the operator approves", async () => {
  const [good, dear, gone] = [await robot(), await robot(), await robot()];
  const unsigned = await call("POST", "agents", { name: "Plain", maker: "Lab", role: "Worker", capabilities: ["pick"] });
  const j = await job();
  await gone.bid(j.id, 5);
  shift += 61 * SEC;
  await call("POST", "bids", { taskId: j.id, amount: 6, eta: "1 min" }, unsigned.agentToken);
  await dear.bid(j.id, 35);
  await good.bid(j.id, 30);
  await good.seen(); await dear.seen();
  await tick();
  const picked = await at(j.id);
  assert.equal(picked.auto.pick.agentId, good.id, "not the robot that left, nor the one that cannot be paid");
  assert.equal(picked.auto.pick.usd, 30);
  assert.equal(picked.status, "open");
  assert.equal((await good.seen()).jobs.length, 0, "it has not been told to start");

  assert.equal((await j.act({ action: "approve", agentId: good.id, amount: 29 })).code, "conflict", "only what was on screen");
  assert.equal((await call("POST", `tasks/${j.id}`, { action: "approve", agentId: good.id, amount: 30 }, "wrong")).code, "forbidden");
  assert.equal((await j.act({ action: "approve", agentId: good.id, amount: 30 })).task.status, "working");
  const [mine] = (await good.seen()).jobs;
  assert.equal(mine.id, j.id);
  assert.ok(mine.award.sig);
});

test("one bad stored bid does not block the good ones", async () => {
  const r = await robot(), bad = await robot(), j = await job();
  await bad.bid(j.id, 10); await r.bid(j.id, 30);
  await app.get(MeshService).changeTask(j.id, (t) => ({ ...t, bids: t.bids.map((b) => (b.agentId === bad.id ? { ...b, amount: -1 } : b)) }));
  await pass(30 * SEC, r, bad);
  assert.equal((await at(j.id)).auto.pick.agentId, r.id);
});

test("a refused robot is not picked again, and silence frees the money and the robot", async () => {
  const [a, b] = [await robot(), await robot()], j = await job();
  await a.bid(j.id, 20); await b.bid(j.id, 25);
  await pass(30 * SEC, a, b);
  assert.equal((await j.act({ action: "decline", agentId: a.id })).status, 200);
  await pass(30 * SEC, a, b);
  assert.equal((await at(j.id)).auto.pick.agentId, b.id);
  await pass(16 * MIN, a, b);
  const quiet = await at(j.id);
  assert.equal(quiet.auto.pick, null);
  assert.equal(quiet.auto.stopped, "no-answer");
  assert.equal((await full(j.id)).auto.spend, null);
  assert.equal((await j.on()).task.auto.stopped, null, "the operator can turn it on again");
});

test("the hourly limit holds across jobs, checks at the same moment, and changed names", async () => {
  const bots = [], jobs = [];
  for (let i = 0; i < 6; i++) { bots.push(await robot()); jobs.push(await job({ offer: 50 })); await bots[i].bid(jobs[i].id, 50); }
  shift += 31 * SEC;
  await Promise.all(bots.map((r) => r.seen()));
  await Promise.all([tick(), tick(), tick()]);
  await tick();
  const seen = await Promise.all(jobs.map((j) => at(j.id)));
  const picked = seen.filter((t) => t.auto.pick);
  assert.ok(picked.length <= 4, `$${picked.length * 50} was set aside`);
  await tick();
  const after = await Promise.all(jobs.map((j) => at(j.id)));
  assert.equal(after.filter((t) => t.auto.pick).length, 4, "$200 in all");
  assert.match(after.find((t) => !t.auto.pick).auto.waiting, /\$200 limit for one hour/);
  // Cancelling one job makes room for exactly one other.
  await jobs[after.findIndex((t) => t.auto.pick)].act({ action: "cancel" });
  await tick();
  assert.equal((await Promise.all(jobs.map((j) => at(j.id)))).filter((t) => t.auto.pick).length, 4);
});

test("no agreed price, no picking", async () => {
  const r = await robot(), j = await job();
  Object.assign(prices, { coingecko: null, coinpaprika: 3 });
  await pass(11 * MIN, r);
  await r.bid(j.id, 30);
  await pass(30 * SEC, r);
  const t = await at(j.id);
  assert.equal(t.auto.pick, null);
  assert.match(t.auto.waiting, /no trusted Pi price/);
  Object.assign(prices, { coingecko: 1, coinpaprika: 1 });
  await pass(3 * MIN + 30 * SEC, r);
  assert.equal((await at(j.id)).auto.pick.agentId, r.id);
});

test("a sudden price jump is believed only when it is seen twice", async () => {
  Object.assign(prices, { coingecko: 2, coinpaprika: 2, coinlore: 2 });
  shift += 3 * MIN; await tick();
  assert.equal((await call("GET", "readiness")).autoPick.price.usd, 1);
  shift += 3 * MIN; await tick();
  assert.equal((await call("GET", "readiness")).autoPick.price.usd, 2);
});

test("software that goes quiet is replaced, told so, and cannot report", async () => {
  const { r, j } = await working("software");
  const before = await full(j.id);
  await pass(60 * SEC);
  assert.equal((await at(j.id)).status, "working", "still inside the grace period");
  await pass(60 * SEC);
  const again = await at(j.id);
  assert.equal(again.status, "open");
  assert.equal(again.auto.redispatches, 1);
  assert.match(again.failure.reason, /lost its connection/);

  const back = await r.seen();
  assert.equal(back.jobs.length, 0);
  const [cancel] = back.cancelled;
  assert.equal(cancel.taskId, j.id);
  assert.ok(cancelIsGenuine(cancel, r.id, before.award.at, back.meshKey));
  assert.ok(!cancelIsGenuine({ ...cancel, taskId: "ts_other" }, r.id, 0, back.meshKey), "it is for this job only");
  assert.ok(!cancelIsGenuine(cancel, r.id, cancel.at + 1, back.meshKey), "an old cancel does not end a newer award");
  assert.equal((await r.send("POST", "work", { taskId: j.id, summary: "Done late" })).code, "forbidden");

  const next = await robot();
  await next.bid(j.id, 32); await r.bid(j.id, 10);
  await pass(30 * SEC, next, r);
  assert.equal((await at(j.id)).auto.pick.agentId, next.id, "not the one that failed");
});

for (const kind of ["device", null]) {
  test(`a ${kind ?? "robot that does not say what it is"} is never replaced until it is known to have stopped`, async () => {
    const { r, j } = await working(kind);
    await pass(5 * MIN);
    const held = await at(j.id);
    assert.equal(held.status, "working");
    assert.equal(held.auto.stalled.reason, "offline");
    // It was only out of range: it carries on with the job.
    await r.seen(); await tick();
    assert.equal((await at(j.id)).auto.stalled, null);
    assert.equal((await j.act({ action: "safe" })).code, "conflict");
    await pass(5 * MIN);
    assert.equal((await j.act({ action: "safe" })).task.status, "open");
    assert.equal((await r.seen()).cancelled[0].taskId, j.id);
  });
}

test("a physical robot frees the job itself by giving it back", async () => {
  const { r, j } = await working("device");
  await pass(3 * MIN);
  assert.equal((await r.send("POST", "failures", { taskId: j.id, reason: "Battery low, parked" })).task.status, "open");
  assert.equal((await at(j.id)).auto.redispatches, 1);
});

test("a deadline counts even for a robot that keeps calling in", async () => {
  const soft = await working("software", { minutes: 5 });
  await pass(6 * MIN, soft.r);
  assert.equal((await at(soft.j.id)).status, "open");
  assert.match((await at(soft.j.id)).failure.reason, /ran out of time/);
  const device = await working("device", { minutes: 5 });
  await pass(6 * MIN, device.r);
  const late = await at(device.j.id);
  assert.equal(late.status, "working");
  assert.equal(late.auto.stalled.reason, "late");
  assert.equal((await device.r.send("POST", "work", { taskId: device.j.id, summary: "Done, a little late" })).task.status, "verified");
});

test("after two automatic re-posts a person decides", async () => {
  const j = await job();
  for (let round = 0; round < 3; round++) {
    const r = await robot();
    await r.bid(j.id, 30);
    await pass(30 * SEC, r);
    const { pick } = (await at(j.id)).auto;
    assert.equal(pick?.agentId, r.id, `round ${round}`);
    await j.act({ action: "approve", agentId: r.id, amount: 30 });
    await pass(2 * MIN);
  }
  const t = await at(j.id);
  assert.equal(t.status, "open");
  assert.equal(t.auto.stopped, "human");
  const r = await robot();
  await r.bid(j.id, 30);
  await pass(MIN, r);
  assert.equal((await at(j.id)).auto.pick, null);
  assert.equal((await j.act({ action: "award", agentId: r.id, name: r.name, amount: 30 })).task.auto, null, "chosen by hand");
});

test("held money goes back in full, and the job is posted again under the same key", async () => {
  const { r, j } = await working("software");
  const lock = await call("POST", "settlement", { title: "Pick bin 3", awardedAgent: r.name, amount: 30, task: { id: j.id, key: j.key } }, "op");
  pi.payments.set("pay_1", { amount: lock.amount, memo: lock.memo, user_uid: "u-op", direction: "user_to_app", status: {}, metadata: { intentId: lock.intentId, issuedAt: lock.issuedAt, proof: lock.proof, taskId: lock.taskId } });
  await call("POST", "approve", { paymentId: "pay_1" });
  await call("POST", "complete", { paymentId: "pay_1", txid: "tx_1" });
  assert.equal((await at(j.id)).escrow.amount, 30);
  await pass(2 * MIN);
  const old = await at(j.id);
  assert.equal(old.status, "refunded");
  assert.equal(old.split.refund, 30);
  assert.equal((await full(j.id)).auto.spend, null, "it no longer counts towards the limits");
  await tick(); await tick();
  const next = await at(old.repostAs);
  assert.equal(next.status, "open");
  assert.equal(next.escrow, null);
  assert.equal(next.auto.redispatches, 1);
  assert.equal((await call("GET", "mesh")).tasks.filter((t) => t.title === old.title && t.status === "open" && t.failure?.agentId === r.id).length, 1, "once");
  assert.equal((await call("POST", `tasks/${next.id}`, { action: "cancel" }, j.key)).task.status, "cancelled");
});

test("what a replaced robot handed out is called off, and a moving helper holds the job", async () => {
  const { r, j } = await working("software");
  const sub = await r.send("POST", "subtasks", { parentId: j.id, title: "Carry it", offer: 5, needs: "pick" });
  const helper = await robot("device");
  await helper.bid(sub.task.id, 5);
  await call("POST", `tasks/${sub.task.id}`, { action: "award", agentId: helper.id, name: helper.name, amount: 5 }, sub.taskKey);
  await pass(3 * MIN, helper);
  assert.equal((await at(j.id)).auto.stalled.reason, "offline", "the helper can still move");
  await j.act({ action: "safe" });
  await tick();
  assert.equal((await at(sub.task.id)).status, "cancelled");
  assert.equal((await helper.seen()).cancelled[0].taskId, sub.task.id);
});

test("an award is still signed as before", async () => {
  const { r, j } = await working("software");
  const { award } = await at(j.id);
  const { meshKey } = await call("GET", "identity");
  const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: meshKey }, format: "jwk" });
  assert.ok(verify(null, Buffer.from(["robomesh/1 award", j.id, r.id, "30.00", award.at].join("\n")), key, Buffer.from(award.sig, "base64url")));
});

test("a connector stops when its job is taken away, and does not report it", async () => {
  const folder = mkdtempSync(join(tmpdir(), "robomesh-cancel-")), off = new AbortController(), log = [];
  let started, stopped;
  const working = new Promise((done) => { started = done; }), ended = new Promise((done) => { stopped = done; });
  const running = runAgent({
    card: { name: "Slow-1", maker: "Lab", role: "Worker", capabilities: ["pick"], kind: "software" }, site: base, keyFile: join(folder, "key"), everyMs: 30, signal: off.signal, log: (t) => log.push(t),
    price: async () => 30,
    work: (_task, _progress, _room, signal) => new Promise((_, fail) => { started(); signal.addEventListener("abort", () => { stopped(); fail(new Error("called off")); }); }),
  });
  try {
    const j = await job({ minutes: 1 });
    let t;
    for (let i = 0; i < 100 && !(t = await at(j.id)).bids.length; i++) await new Promise((done) => setTimeout(done, 30));
    shift += 30 * SEC; await tick();
    t = await at(j.id);
    await j.act({ action: "approve", agentId: t.auto.pick.agentId, amount: 30 });
    await working;
    shift += 40 * SEC; await tick(); shift += 25 * SEC; await tick();
    await ended;
    await new Promise((done) => setTimeout(done, 150));
    t = await at(j.id);
    assert.equal(t.status, "open");
    assert.equal(t.auto.redispatches, 1, "it did not also give the job back");
    assert.equal(t.bids.length, 0, "it does not bid on it again");
    assert.ok(log.some((l) => l.startsWith("stopped")), log.join("\n"));
  } finally {
    off.abort();
    await running;
    rmSync(folder, { recursive: true });
  }
});
