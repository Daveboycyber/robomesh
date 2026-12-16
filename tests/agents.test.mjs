import test from "node:test";
import assert from "node:assert/strict";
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
