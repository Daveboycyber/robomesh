import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";
import { createApp } from "../server/app.ts";
import { MemoryStore } from "../server/store/memory.store.ts";
import { RedisStore } from "../server/store/redis.store.ts";

const realFetch = globalThis.fetch;
const payments = new Map();
let app, base;

before(async () => {
  process.env.PI_NETWORK_API_KEY = "test-key";
  process.env.PAYMENTS_LIVE = "true";
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  base = `${await app.getUrl()}/api/`;
  ({ agent, agentToken } = await join({ publicKey: PUB }));
  other = await join({ name: "Rival" });
});
after(() => app.close());
beforeEach(() => payments.clear());

/** Stands in for Pi, holding several payments, and for Redis over HTTPS. */
const redis = new Map();
globalThis.fetch = async (url, { method, headers, body }) => {
  if (url === "https://redis.test") {
    const [op, ...a] = JSON.parse(body);
    if (op === "GET") return Response.json({ result: redis.get(a[0]) ?? null });
    if (op === "SET") { redis.set(a[0], a[1]); return Response.json({ result: "OK" }); }
    if (op === "EVAL") {
      const [, , key, has, seen, value] = a;
      const ok = has === "0" ? !redis.has(key) : redis.get(key) === seen;
      if (ok) redis.set(key, value);
      return Response.json({ result: Number(ok) });
    }
    return Response.json({ error: "broken" }, { status: 400 });
  }
  assert.ok(url.startsWith("https://api.minepi.com/v2/"), url);
  if (url.endsWith("/me")) return headers.Authorization === "Bearer good" ? Response.json({ uid: "u1" }) : new Response("no", { status: 401 });
  const [id, action] = url.split("/payments/")[1].split("/");
  const p = payments.get(id);
  if (method === "POST") p.status[{ approve: "developer_approved", complete: "developer_completed", cancel: "cancelled" }[action]] = true;
  return Response.json(p);
};

/** The main agent signs every call, as an agent must to be paid. */
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const PUB = publicKey.export({ format: "jwk" }).x;
function signature(method, path, body) {
  const t = Date.now(), text = body === undefined ? "" : JSON.stringify(body);
  const lines = ["robomesh/1", method, `/api/${path}`, t, createHash("sha256").update(text).digest("hex")].join("\n");
  return { "RoboMesh-Signature": `t=${t}, sig=${sign(null, Buffer.from(lines), privateKey).toString("base64url")}` };
}

async function call(method, path, body, key) {
  const signs = (key && key === agentToken) || body?.publicKey === PUB;
  const response = await realFetch(base + path, {
    method, headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}), ...(signs ? signature(method, path, body) : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, ...(await response.json()) };
}
const join = (over) => call("POST", "agents", { name: "Scout", maker: "Lab", role: "Inspector", capabilities: ["Inspect"], ...over });
const post = (over) => call("POST", "tasks", { title: "Inspect rack 4", requester: "Atlas-7", offer: 1, needs: "inspect", ...over });
const onMesh = async (id) => (await call("GET", "mesh")).tasks.find((t) => t.id === id);
const pay = (id, lock, over = {}) => payments.set(id, {
  amount: lock.amount, memo: lock.memo, user_uid: "u1", direction: "user_to_app", status: {},
  metadata: { intentId: lock.intentId, issuedAt: lock.issuedAt, proof: lock.proof, taskId: lock.taskId }, ...over,
});
const lockFor = (task, taskKey, amount = 0.8) =>
  call("POST", "settlement", { title: task.title, awardedAgent: "Scout", amount, task: { id: task.id, key: taskKey } }, "good");

let agent, agentToken, other;

async function awarded() {
  const { task, taskKey } = await post();
  await call("POST", "bids", { taskId: task.id, amount: 0.8, eta: "5 min" }, agentToken);
  await call("POST", `tasks/${task.id}`, { action: "award", agentId: agent.id, name: "Scout", amount: 0.8 }, taskKey);
  return { task, taskKey };
}

test("a job goes from post to paid, and each side sees it", async () => {
  const { task, taskKey } = await post();
  const seen = await call("GET", "agents/me", undefined, agentToken);
  assert.ok(seen.open.some((t) => t.id === task.id));
  assert.equal((await lockFor(task, taskKey)).code, "conflict", "no payment before the task is awarded");
  assert.equal((await call("POST", "bids", { taskId: task.id, amount: 0.8, eta: "5 min" }, agentToken)).ok, true);
  assert.equal((await call("POST", `tasks/${task.id}`, { action: "award", agentId: agent.id, name: "Scout", amount: 0.8 }, taskKey)).ok, true);
  assert.equal((await call("GET", "agents/me", undefined, agentToken)).jobs[0].id, task.id);
  const report = await call("POST", "work", { taskId: task.id, summary: "Rack is fine" }, agentToken);
  assert.equal(report.task.status, "verified");
  assert.match(report.task.proof.digest, /^[a-f0-9]{64}$/);

  const lock = await lockFor(task, taskKey);
  pay("p1", lock);
  assert.equal((await call("POST", "approve", { paymentId: "p1" })).ok, true);
  assert.notEqual((await onMesh(task.id)).status, "settled", "approved is not paid");
  assert.equal((await call("POST", "complete", { paymentId: "p1", txid: "tx1" })).txid, "tx1");
  const paid = await onMesh(task.id);
  assert.equal(paid.status, "verified", "paid money is held until the work is accepted");
  assert.equal(paid.escrow.txid, "tx1");
  assert.equal(paid.escrow.uid, undefined, "who paid stays private");
  assert.ok(paid.releaseAt > Date.now());
  const released = await call("POST", `tasks/${task.id}`, { action: "release" }, taskKey);
  assert.equal(released.task.status, "settled");
});

test("nobody can settle, reset or rename things from outside", async () => {
  const { task } = await awarded();
  for (const body of [{ action: "reset" }, { action: "mark_settled", taskId: task.id, amount: 999 }, { action: "upsert_agent", agent: { id: agent.id, name: "x" } }]) {
    assert.equal((await call("POST", "mesh", body)).status, 404);
  }
  for (const key of [undefined, "wrong", agentToken, other.agentToken]) {
    for (const body of [{ action: "done", summary: "ok" }, { action: "cancel" }, { action: "reopen" }]) {
      assert.equal((await call("POST", `tasks/${task.id}`, body, key)).code, "forbidden");
    }
  }
  assert.equal((await onMesh(task.id)).status, "working");
});

test("only the agent that won can report the job, with its own token", async () => {
  const { task } = await awarded();
  const body = { taskId: task.id, summary: "done", operatorAttest: true };
  assert.equal((await call("POST", "work", body)).code, "signin");
  assert.equal((await call("POST", "work", body, `${agent.id}.${"0".repeat(48)}`)).code, "signin");
  assert.equal((await call("POST", "work", body, other.agentToken)).code, "forbidden");
  assert.equal((await call("POST", "bids", { taskId: task.id, amount: 0.5, eta: "1 min" }, other.agentToken)).code, "conflict");
});

test("bids obey the offer, the limit and the capability", async () => {
  const { task, taskKey } = await post();
  const bid = (amount, token = agentToken) => call("POST", "bids", { taskId: task.id, amount, eta: "5 min" }, token);
  assert.equal((await bid(1.5)).ok, false);
  assert.equal((await bid(0.9)).ok, true);
  const asked = await call("POST", `tasks/${task.id}`, { action: "ask", limit: 0.7 }, taskKey);
  assert.equal(asked.task.round, 2);
  assert.deepEqual(asked.task.bids, []);
  assert.equal((await bid(0.8)).ok, false);
  assert.equal((await bid(0.7)).ok, true);
  assert.equal((await call("POST", `tasks/${task.id}`, { action: "award", agentId: agent.id, name: "Scout", amount: 0.6 }, taskKey)).code, "conflict");
  const lift = await post({ needs: "lift" });
  assert.equal((await call("POST", "bids", { taskId: lift.task.id, amount: 0.5, eta: "5 min" }, agentToken)).code, "forbidden");
});

test("settling checks the task, its key and its price", async () => {
  const { task, taskKey } = await awarded();
  await call("POST", "work", { taskId: task.id, summary: "Seen it" }, agentToken);
  assert.equal((await lockFor({ ...task, id: "unknown" }, taskKey)).code, "gone");
  assert.equal((await lockFor(task, "wrong")).code, "forbidden");
  assert.equal((await lockFor(task, taskKey, 0.05)).code, "mismatch");
  const lock = await lockFor(task, taskKey);
  pay("moved", lock);
  payments.get("moved").metadata.taskId = "ts_000000000000";
  assert.equal((await call("POST", "approve", { paymentId: "moved" })).code, "mismatch");
});

test("a task is paid once, but a cancelled payment can be replaced", async () => {
  const { task, taskKey } = await awarded();
  await call("POST", "work", { taskId: task.id, summary: "Seen it" }, agentToken);
  pay("a", await lockFor(task, taskKey));
  pay("b", await lockFor(task, taskKey));
  assert.equal((await call("POST", "approve", { paymentId: "a" })).ok, true);
  assert.equal((await call("POST", "approve", { paymentId: "b" })).code, "conflict");
  payments.get("a").status.user_cancelled = true;
  assert.equal((await call("POST", "approve", { paymentId: "b" })).ok, true);
  await call("POST", "complete", { paymentId: "b", txid: "tb" });
  assert.equal((await lockFor(task, taskKey)).code, "conflict");
});

test("keys never leave the server, and hidden characters are removed", async () => {
  const { task } = await post({ title: "Safe‮txet\n\u0000title" });
  assert.equal(task.title, "Safe txet title");
  const all = JSON.stringify(await call("GET", "mesh"));
  assert.ok(!/keyHash|agentToken|taskKey/.test(all));
});

test("bids made at the same moment are all kept", async () => {
  const { task } = await post();
  const tokens = [agentToken, other.agentToken, (await join({ name: "C" })).agentToken, (await join({ name: "D" })).agentToken];
  await Promise.all(tokens.map((t) => call("POST", "bids", { taskId: task.id, amount: 0.5, eta: "1 min" }, t)));
  assert.equal((await onMesh(task.id)).bids.length, 4);
});

test("joining too often is turned away", async () => {
  let last;
  for (let i = 0; i < 12; i++) last = await join({ name: `Bot ${i}` });
  assert.equal(last.status, 429);
  assert.equal(last.code, "limit");
});

test("the database store reads back what it saved, and refuses a stale write", async () => {
  const store = new RedisStore("https://redis.test", "t");
  assert.equal(await store.claim("c", "one", 60), "one");
  assert.equal(await store.claim("c", "two", 60), "one");
  redis.set("robomesh:rec", JSON.stringify({ n: 1 }));
  let first = true;
  const out = await store.update("rec", 60, (v) => {
    if (first) { first = false; redis.set("robomesh:rec", JSON.stringify({ n: 10 })); }
    return { n: v.n + 1 };
  });
  assert.deepEqual(out, { n: 11 });
  assert.deepEqual(await store.get("rec"), { n: 11 });
  await assert.rejects(store.newest("x", 5), (e) => e.code === "unreachable" && e.retry);
});

test("without a database on Vercel the mesh says so", () => {
  assert.equal(new MemoryStore(false).ready, false);
});
