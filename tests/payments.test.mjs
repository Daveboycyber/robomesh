import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tempStore = path.join(os.tmpdir(), `robomesh-test-${process.pid}.json`);
process.env.PI_NETWORK_API_KEY = "test-pi-secret-key";
process.env.ROBOMESH_STORE_PATH = tempStore;

const {
  normalizePiAmount,
  settlementMemo,
  signIntent,
  signSession,
  verifySession,
  verifyPayment,
  publicError,
} = await import("../api/_lib/payments.mjs");

const settlementHandler = (await import("../api/settlement.js")).default;
const readinessHandler = (await import("../api/readiness.js")).default;
const workHandler = (await import("../api/work.js")).default;

function mockRes() {
  const res = {
    statusCode: 200,
    body: null,
    status(code) {
      res.statusCode = code;
      return res;
    },
    json(payload) {
      res.body = payload;
      return res;
    },
  };
  return res;
}

test.after(() => {
  if (fs.existsSync(tempStore)) fs.unlinkSync(tempStore);
});

test("normalizePiAmount formats up to 7 decimals and rejects invalid values", () => {
  assert.equal(normalizePiAmount(1.2), "1.2");
  assert.equal(normalizePiAmount("0.12345674"), "0.1234567");
  assert.throws(() => normalizePiAmount(0));
  assert.throws(() => normalizePiAmount(-1));
  assert.throws(() => normalizePiAmount(10001));
});

test("session token signs and verifies operator identity", () => {
  const token = signSession("uid-42", "daveboy");
  assert.ok(token);
  const parsed = verifySession(token);
  assert.deepEqual(parsed, { uid: "uid-42", username: "daveboy" });
  assert.equal(verifySession(`${token}tampered`), null);
});

test("verifyPayment validates HMAC proof bound to taskId and uid", () => {
  const memo = settlementMemo("Move pallet A-14");
  const intentId = "intent-1";
  const proof = signIntent(intentId, "1.2", memo, "t1", "uid-42");

  const valid = verifyPayment({
    amount: 1.2,
    memo,
    metadata: { intentId, proof, taskId: "t1", uid: "uid-42" },
    status: { cancelled: false },
  });
  assert.equal(valid, null);

  const wrongAmount = verifyPayment({
    amount: 1.5,
    memo,
    metadata: { intentId, proof, taskId: "t1", uid: "uid-42" },
    status: { cancelled: false },
  });
  assert.ok(wrongAmount);

  const wrongTask = verifyPayment({
    amount: 1.2,
    memo,
    metadata: { intentId, proof, taskId: "t2", uid: "uid-42" },
    status: { cancelled: false },
  });
  assert.ok(wrongTask);
});

test("publicError redacts PI_NETWORK_API_KEY", () => {
  const msg = publicError(new Error("Upstream rejected Key test-pi-secret-key"));
  assert.equal(msg.includes("test-pi-secret-key"), false);
  assert.ok(msg.includes("[redacted]"));
});

test("settlement handler locks intent and rejects tampered sessionToken", async () => {
  const workRes = mockRes();
  await workHandler(
    {
      method: "POST",
      body: { taskId: "t2", summary: "Multispectral scan complete", operatorAttest: true },
    },
    workRes
  );
  assert.equal(workRes.statusCode, 200);

  const sessionToken = signSession("uid-99", "alice");
  const resOk = mockRes();
  await settlementHandler(
    {
      method: "POST",
      body: {
        taskId: "t2",
        title: "Scan plot 12",
        amount: 0.45,
        awardedAgent: "Nimbus",
        sessionToken,
      },
    },
    resOk
  );
  assert.equal(resOk.statusCode, 200);
  assert.equal(resOk.body.ok, true);
  assert.equal(resOk.body.uid, "uid-99");
  assert.equal(resOk.body.taskId, "t2");
  assert.ok(resOk.body.proof);

  const resBad = mockRes();
  await settlementHandler(
    {
      method: "POST",
      body: {
        taskId: "t2",
        title: "Scan plot 12",
        amount: 0.45,
        awardedAgent: "Nimbus",
        sessionToken: "bad.token",
      },
    },
    resBad
  );
  assert.equal(resBad.statusCode, 401);
  assert.equal(resBad.body.ok, false);
});

test("readiness handler reports apiKeyConfigured", () => {
  const res = mockRes();
  readinessHandler({ method: "GET" }, res);
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  assert.equal(res.body.apiKeyConfigured, true);
});
