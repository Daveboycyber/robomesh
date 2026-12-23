import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { after, before } from "node:test";
import { createApp } from "../server/app.ts";
import { LockService } from "../server/payments/lock.service.ts";

const KEY = "test-key";
const realFetch = globalThis.fetch;
let payment, calls, fail, app, base, locks;

// The real NestJS app, over real HTTP. Only Pi itself is replaced.
before(async () => {
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  base = `${await app.getUrl()}/api/`;
  locks = app.get(LockService);
});
after(() => app.close());

/** A stand-in for api.minepi.com holding one payment. `fail[action]` breaks that call. */
globalThis.fetch = async (url, { method, headers }) => {
  assert.ok(url.startsWith("https://api.minepi.com/v2/"), url);
  if (url.endsWith("/me")) {
    return headers.Authorization === "Bearer good" ? Response.json({ uid: "u1" }) : new Response("no", { status: 401 });
  }
  const action = method === "GET" ? "get" : url.split("/").pop();
  calls.push(action);
  const broken = fail[action];
  if (broken === "timeout") throw new Error("aborted");
  if (broken === 500) return new Response("oops", { status: 500 });
  if (action === "approve") payment.status.developer_approved = true;
  if (action === "complete") payment.status.developer_completed = true;
  if (action === "cancel") payment.status.cancelled = true;
  if (broken === "lost-reply") throw new Error("aborted");
  return Response.json(payment);
};

async function call(path, body, { method = "POST", auth = "Bearer good", type = "application/json" } = {}) {
  const response = await realFetch(base + path, {
    method, headers: { "Content-Type": type, Authorization: auth },
    body: method === "GET" ? undefined : typeof body === "string" ? body : JSON.stringify(body),
  });
  return { status: response.status, headers: response.headers, ...(await response.json()) };
}

beforeEach(() => {
  process.env.PI_NETWORK_API_KEY = KEY;
  process.env.PAYMENTS_LIVE = "true";
  calls = []; fail = {};
  const memo = "RoboMesh settlement: Carry crate 9";
  const lock = { intentId: "i1", issuedAt: Date.now(), amount: "0.82", memo, uid: "u1" };
  payment = {
    amount: 0.82, memo, user_uid: "u1", direction: "user_to_app", status: {},
    metadata: { intentId: "i1", issuedAt: lock.issuedAt, proof: locks.sign(lock) },
  };
});

test("locks an amount, and refuses bad ones", async () => {
  const good = await call("settlement", { title: "Carry", awardedAgent: "Kite-3", amount: 0.82 });
  assert.equal(good.ok, true);
  assert.equal(good.amount, 0.82);
  for (const amount of [0, -1, "abc", "", null, true, [1], 10001, 1e-9]) {
    assert.equal((await call("settlement", { title: "Carry", awardedAgent: "Kite-3", amount })).ok, false);
  }
});

test("no payment can start while live payments are off", async () => {
  delete process.env.PAYMENTS_LIVE;
  const out = await call("settlement", { title: "Carry", awardedAgent: "Kite-3", amount: 1 });
  assert.equal(out.code, "config");
  assert.match(out.error, /approval is pending/);
  assert.equal((await call("readiness", undefined, { method: "GET" })).paymentsLive, false);
  assert.equal((await call("approve", { paymentId: "p" })).ok, true, "one already open can still finish");
});

test("a missing server key is reported as config, without a retry", async () => {
  delete process.env.PI_NETWORK_API_KEY;
  const out = await call("settlement", { title: "Carry", awardedAgent: "Kite-3", amount: 1 });
  assert.equal(out.code, "config");
  assert.equal(out.retry, false);
});

test("approves a payment this server signed", async () => {
  assert.equal((await call("approve", { paymentId: "p" })).ok, true);
  assert.deepEqual(calls, ["get", "approve"]);
});

test("never approves a changed amount or a cancelled payment", async () => {
  payment.amount = 0.01;
  assert.equal((await call("approve", { paymentId: "p" })).code, "mismatch");
  payment.amount = 0.82;
  payment.status.user_cancelled = true;
  assert.equal((await call("approve", { paymentId: "p" })).code, "cancelled");
  assert.ok(!calls.includes("approve"));
});

test("Pi timing out or failing can be retried", async () => {
  for (const kind of ["timeout", 500]) {
    fail = { get: kind };
    const out = await call("approve", { paymentId: "p" });
    assert.equal(out.status, 503);
    assert.equal(out.retry, true);
  }
});

test("a completion whose reply got lost still counts as completed", async () => {
  fail = { complete: "lost-reply" };
  assert.equal((await call("complete", { paymentId: "p", txid: "tx" })).fulfilled, true);
});

test("completing twice is safe, and a different transaction is refused", async () => {
  await call("complete", { paymentId: "p", txid: "tx" });
  assert.equal((await call("complete", { paymentId: "p", txid: "tx" })).already, true);
  payment.status = {};
  payment.transaction = { txid: "real" };
  assert.equal((await call("complete", { paymentId: "p", txid: "fake" })).code, "mismatch");
});

test("resume finishes a sent payment and leaves an unsent one alone", async () => {
  assert.equal((await call("resume", { paymentId: "p" })).fulfilled, false);
  assert.deepEqual(calls, ["get"]);
  payment.transaction = { txid: "tx" };
  assert.equal((await call("resume", { paymentId: "p" })).fulfilled, true);
});

test("cancel works before the Pi is sent, never after", async () => {
  payment.transaction = { txid: "tx" };
  assert.equal((await call("cancel", { paymentId: "p" })).code, "paid");
  assert.ok(!calls.includes("cancel"));
  delete payment.transaction;
  assert.equal((await call("cancel", { paymentId: "p" })).ok, true);
});

test("only POST is accepted", async () => {
  assert.equal((await call("approve", {}, { method: "GET" })).status, 404);
});

test("a lock needs a real Pi sign-in", async () => {
  const body = { title: "Carry", awardedAgent: "Kite-3", amount: 1 };
  for (const auth of ["", "Bearer forged", "Key test-key"]) {
    const out = await call("settlement", body, { auth });
    assert.equal(out.code, "signin");
    assert.equal(out.proof, undefined);
  }
});

test("a lock cannot be used by someone else, or in the other direction", async () => {
  payment.user_uid = "u2";
  assert.equal((await call("approve", { paymentId: "p" })).code, "mismatch");
  payment.user_uid = "u1";
  payment.direction = "app_to_user";
  assert.equal((await call("approve", { paymentId: "p" })).code, "mismatch");
});

test("an old lock cannot be approved, but a payment already sent can still be finished", async () => {
  const lock = { intentId: "i1", issuedAt: Date.now() - 31 * 60_000, amount: "0.82", memo: payment.memo, uid: "u1" };
  payment.metadata = { intentId: "i1", issuedAt: lock.issuedAt, proof: locks.sign(lock) };
  assert.equal((await call("approve", { paymentId: "p" })).code, "expired");
  assert.equal((await call("complete", { paymentId: "p", txid: "tx" })).fulfilled, true);
});

test("ids that could change the Pi URL are refused before any request", async () => {
  for (const paymentId of ["../me", "p/approve", "p?x=1", "", { a: 1 }, "x".repeat(200)]) {
    assert.equal((await call("approve", { paymentId })).code, "invalid");
  }
  assert.deepEqual(calls, []);
});

test("only JSON is accepted, and Pi's own error text is not passed on", async () => {
  assert.equal((await call("approve", { paymentId: "p" }, { type: "text/plain" })).ok, false);
  assert.ok(!JSON.stringify(await call("settlement", { title: "a", awardedAgent: "b", amount: 1 }, { auth: "Bearer x" })).includes(KEY));
});

test("readiness says whether a key is set, and never shows it", async () => {
  const out = await call("readiness", null, { method: "GET" });
  assert.equal(out.apiKeyConfigured, true);
  assert.equal(out.headers.get("cache-control"), "no-store");
  assert.equal(out.headers.get("x-powered-by"), null);
  assert.ok(!JSON.stringify(out).includes(KEY));
});

test("broken or oversized bodies get a clean refusal", async () => {
  const broken = await call("approve", "{nope");
  assert.equal(broken.status, 400);
  assert.equal(broken.code, "invalid");
  assert.equal((await call("approve", { paymentId: "p", junk: "x".repeat(20000) })).status, 413);
});
