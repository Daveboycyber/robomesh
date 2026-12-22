import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tempStore = path.join(os.tmpdir(), `robomesh-agents-test-${process.pid}.json`);
process.env.PI_NETWORK_API_KEY = "test-pi-secret-key";
process.env.ROBOMESH_STORE_PATH = tempStore;

const meshHandler = (await import("../api/mesh.js")).default;
const agentsHandler = (await import("../api/agents.js")).default;
const bidsHandler = (await import("../api/bids.js")).default;
const workHandler = (await import("../api/work.js")).default;
const settlementHandler = (await import("../api/settlement.js")).default;
const { canonicalBidPayload, canonicalWorkPayload } = await import("../api/_lib/meshStore.mjs");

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

test("external agent registers, bids, verifies execution proof, and unlocks settlement", async () => {
  // 1. Reset shared mesh
  const resetRes = mockRes();
  await meshHandler({ method: "POST", body: { action: "reset" } }, resetRes);
  assert.equal(resetRes.statusCode, 200);

  // 2. Register external robot
  const regRes = mockRes();
  await agentsHandler(
    {
      method: "POST",
      body: {
        name: "Rover-X",
        maker: "MeshRobotics",
        role: "Inspection rover",
        capabilities: ["inspect", "lidar", "indoor"],
        endpoint: "https://rover-x.example.com/hook",
      },
    },
    regRes
  );
  assert.equal(regRes.statusCode, 201);
  assert.equal(regRes.body.ok, true);
  const { agent, agentToken } = regRes.body;
  assert.equal(agent.source, "external");
  assert.ok(agentToken.startsWith("rm_"));

  // 3. Reject bid with bad token
  const badBidRes = mockRes();
  await bidsHandler(
    {
      method: "POST",
      headers: { authorization: "Bearer rm_wrong" },
      body: { taskId: "t1", agentId: agent.id, amount: 0.75, eta: "3 min" },
    },
    badBidRes
  );
  assert.equal(badBidRes.statusCode, 401);

  // 4. Submit valid external bid on t1
  const bidRes = mockRes();
  await bidsHandler(
    {
      method: "POST",
      headers: { authorization: `Bearer ${agentToken}` },
      body: { taskId: "t1", agentId: agent.id, amount: 0.75, eta: "3 min", note: "lidar ready" },
    },
    bidRes
  );
  assert.equal(bidRes.statusCode, 200);
  assert.equal(bidRes.body.ok, true);
  assert.ok(bidRes.body.task.bids.some((b) => b.agentId === agent.id && b.active && b.amount === 0.75));

  // 5. Award t1 to Rover-X (working)
  const awardedTask = {
    ...bidRes.body.task,
    status: "working",
    awardedTo: agent.id,
    amount: 0.75,
    bids: bidRes.body.task.bids.map((b) => ({ ...b, active: false })),
  };
  const awardSyncRes = mockRes();
  await meshHandler(
    { method: "POST", body: { action: "upsert_task", task: awardedTask } },
    awardSyncRes
  );
  assert.equal(awardSyncRes.statusCode, 200);

  // 6. Settlement must fail while task is working and unverified
  const unverifiedSettleRes = mockRes();
  await settlementHandler(
    {
      method: "POST",
      body: {
        taskId: "t1",
        title: awardedTask.title,
        amount: 0.75,
        awardedAgent: agent.name,
      },
    },
    unverifiedSettleRes
  );
  assert.equal(unverifiedSettleRes.statusCode, 400);
  assert.match(unverifiedSettleRes.body.error, /execution proof/i);

  // 7. Reject execution proof without token for external agent
  const noAuthWorkRes = mockRes();
  await workHandler(
    {
      method: "POST",
      body: { taskId: "t1", summary: "Done without token" },
    },
    noAuthWorkRes
  );
  assert.equal(noAuthWorkRes.statusCode, 401);

  // 8. Submit authenticated execution proof
  const workRes = mockRes();
  await workHandler(
    {
      method: "POST",
      headers: { authorization: `Bearer ${agentToken}` },
      body: {
        taskId: "t1",
        summary: "Delivered pallet A-14 to bay 3",
        telemetry: "lidar-scan: ok; bay-3-rfid: confirmed",
      },
    },
    workRes
  );
  assert.equal(workRes.statusCode, 200);
  assert.equal(workRes.body.ok, true);
  assert.equal(workRes.body.task.status, "verified");
  assert.equal(workRes.body.executionProof.source, "external");
  assert.equal(workRes.body.executionProof.proofDigest.length, 64);

  // 9. Settlement succeeds once verified
  const settleRes = mockRes();
  await settlementHandler(
    {
      method: "POST",
      body: {
        taskId: "t1",
        title: awardedTask.title,
        amount: 0.75,
        awardedAgent: agent.name,
        proofDigest: workRes.body.executionProof.proofDigest,
      },
    },
    settleRes
  );
  assert.equal(settleRes.statusCode, 200);
  assert.equal(settleRes.body.ok, true);
});

test("Ed25519 agent registers publicKey, signs bid and execution proof, and rejects tampering", async () => {
  const resetRes = mockRes();
  await meshHandler({ method: "POST", body: { action: "reset" } }, resetRes);
  assert.equal(resetRes.statusCode, 200);

  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const pubPem = publicKey.export({ format: "pem", type: "spki" }).toString();

  // Reject invalid publicKey
  const badKeyRes = mockRes();
  await agentsHandler(
    {
      method: "POST",
      body: {
        name: "BadKeyBot",
        maker: "TestLab",
        role: "Courier",
        publicKey: "not-a-valid-key",
      },
    },
    badKeyRes
  );
  assert.equal(badKeyRes.statusCode, 400);

  // Register valid Ed25519 machine identity
  const regRes = mockRes();
  await agentsHandler(
    {
      method: "POST",
      body: {
        name: "OM1-Go2",
        maker: "OpenMind",
        role: "Quadruped scout",
        capabilities: ["om1", "inspect", "lidar"],
        publicKey: pubPem,
      },
    },
    regRes
  );
  assert.equal(regRes.statusCode, 201);
  const { agent, agentToken } = regRes.body;
  assert.equal(agent.identityVerified, true);
  assert.equal(agent.keyFingerprint.length, 16);

  // Reject unsigned bid when publicKey is registered
  const unsignedBidRes = mockRes();
  await bidsHandler(
    {
      method: "POST",
      headers: { authorization: `Bearer ${agentToken}` },
      body: { taskId: "t1", agentId: agent.id, amount: 0.8, eta: "2 min" },
    },
    unsignedBidRes
  );
  assert.equal(unsignedBidRes.statusCode, 401);

  // Sign canonical bid payload and submit
  const bidPayload = canonicalBidPayload({
    taskId: "t1",
    agentId: agent.id,
    amount: 0.8,
    eta: "2 min",
    round: 1,
  });
  const bidSig = crypto.sign(null, Buffer.from(bidPayload, "utf8"), privateKey).toString("base64");

  // Reject tampered amount with original signature
  const tamperedBidRes = mockRes();
  await bidsHandler(
    {
      method: "POST",
      headers: { authorization: `Bearer ${agentToken}` },
      body: { taskId: "t1", agentId: agent.id, amount: 0.5, eta: "2 min", signature: bidSig },
    },
    tamperedBidRes
  );
  assert.equal(tamperedBidRes.statusCode, 401);

  // Accept valid signed bid
  const validBidRes = mockRes();
  await bidsHandler(
    {
      method: "POST",
      headers: { authorization: `Bearer ${agentToken}` },
      body: { taskId: "t1", agentId: agent.id, amount: 0.8, eta: "2 min", signature: bidSig },
    },
    validBidRes
  );
  assert.equal(validBidRes.statusCode, 200);
  const savedBid = validBidRes.body.task.bids.find((b) => b.agentId === agent.id && b.active);
  assert.equal(savedBid.signatureVerified, true);

  // Award task to OM1-Go2
  const awardedTask = {
    ...validBidRes.body.task,
    status: "working",
    awardedTo: agent.id,
    amount: 0.8,
    bids: validBidRes.body.task.bids.map((b) => ({ ...b, active: false })),
  };
  const awardSyncRes = mockRes();
  await meshHandler(
    { method: "POST", body: { action: "upsert_task", task: awardedTask } },
    awardSyncRes
  );
  assert.equal(awardSyncRes.statusCode, 200);

  // Sign execution proof
  const summary = "Inspected pallet A-14 and verified dock alignment";
  const telemetry = "lidar: ok; battery: 88%";
  const outputHash = "sha256:deadbeef";
  const workPayload = canonicalWorkPayload({
    taskId: "t1",
    agentId: agent.id,
    summary,
    telemetry,
    outputHash,
  });
  const workSig = crypto.sign(null, Buffer.from(workPayload, "utf8"), privateKey).toString("base64");

  // Reject unsigned work proof
  const unsignedWorkRes = mockRes();
  await workHandler(
    {
      method: "POST",
      headers: { authorization: `Bearer ${agentToken}` },
      body: { taskId: "t1", summary, telemetry, outputHash },
    },
    unsignedWorkRes
  );
  assert.equal(unsignedWorkRes.statusCode, 401);

  // Accept valid signed work proof
  const validWorkRes = mockRes();
  await workHandler(
    {
      method: "POST",
      headers: { authorization: `Bearer ${agentToken}` },
      body: { taskId: "t1", summary, telemetry, outputHash, signature: workSig },
    },
    validWorkRes
  );
  assert.equal(validWorkRes.statusCode, 200);
  assert.equal(validWorkRes.body.task.status, "verified");
  assert.equal(validWorkRes.body.executionProof.signatureVerified, true);
  assert.equal(validWorkRes.body.executionProof.keyFingerprint, agent.keyFingerprint);
});
