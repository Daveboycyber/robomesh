import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tempStore = path.join(os.tmpdir(), `robomesh-mcp-test-${process.pid}.json`);
process.env.PI_NETWORK_API_KEY = "test-pi-secret-key";
process.env.ROBOMESH_STORE_PATH = tempStore;

const meshHandler = (await import("../api/mesh.js")).default;
const mcpHandler = (await import("../api/mcp.js")).default;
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

test("MCP GET discovery, initialize, and tools/list", async () => {
  const getRes = mockRes();
  await mcpHandler({ method: "GET" }, getRes);
  assert.equal(getRes.statusCode, 200);
  assert.equal(getRes.body.ok, true);
  assert.deepEqual(getRes.body.tools, [
    "discover_robots",
    "broadcast_task",
    "award_bid",
    "verify_execution",
  ]);

  const initRes = mockRes();
  await mcpHandler(
    { method: "POST", body: { jsonrpc: "2.0", id: 1, method: "initialize" } },
    initRes
  );
  assert.equal(initRes.statusCode, 200);
  assert.equal(initRes.body.result.serverInfo.name, "robomesh-mcp");

  const listRes = mockRes();
  await mcpHandler(
    { method: "POST", body: { jsonrpc: "2.0", id: 2, method: "tools/list" } },
    listRes
  );
  assert.equal(listRes.statusCode, 200);
  assert.equal(listRes.body.result.tools.length, 4);
});

test("MCP tools/call end-to-end: discover -> broadcast -> award -> verify -> settle", async () => {
  const resetRes = mockRes();
  await meshHandler({ method: "POST", body: { action: "reset" } }, resetRes);
  assert.equal(resetRes.statusCode, 200);

  // 1. discover_robots
  const discoverRes = mockRes();
  await mcpHandler(
    {
      method: "POST",
      body: {
        jsonrpc: "2.0",
        id: 10,
        method: "tools/call",
        params: { name: "discover_robots", arguments: { capability: "aerial" } },
      },
    },
    discoverRes
  );
  assert.equal(discoverRes.statusCode, 200);
  const discovered = discoverRes.body.result.structuredContent;
  assert.ok(discovered.count >= 1);
  assert.ok(discovered.agents.some((a) => a.id === "nimbus"));

  // 2. broadcast_task
  const broadcastRes = mockRes();
  await mcpHandler(
    {
      method: "POST",
      body: {
        jsonrpc: "2.0",
        id: 11,
        method: "tools/call",
        params: {
          name: "broadcast_task",
          arguments: {
            title: "Thermal scan roof sector B",
            amount: 0.65,
            capability: "aerial",
            simulateBids: true,
          },
        },
      },
    },
    broadcastRes
  );
  assert.equal(broadcastRes.statusCode, 200);
  const createdTask = broadcastRes.body.result.structuredContent.task;
  assert.equal(createdTask.status, "open");
  assert.ok(createdTask.bids.length >= 1);
  const winningAgentId = createdTask.bids[0].agentId;

  // 3. award_bid
  const awardRes = mockRes();
  await mcpHandler(
    {
      method: "POST",
      body: {
        jsonrpc: "2.0",
        id: 12,
        method: "tools/call",
        params: {
          name: "award_bid",
          arguments: { taskId: createdTask.id, agentId: winningAgentId },
        },
      },
    },
    awardRes
  );
  assert.equal(awardRes.statusCode, 200);
  const awardedTask = awardRes.body.result.structuredContent.task;
  assert.equal(awardedTask.status, "working");
  assert.equal(awardedTask.awardedTo, winningAgentId);

  // 4. verify_execution
  const verifyRes = mockRes();
  await mcpHandler(
    {
      method: "POST",
      body: {
        jsonrpc: "2.0",
        id: 13,
        method: "tools/call",
        params: {
          name: "verify_execution",
          arguments: {
            taskId: createdTask.id,
            summary: "Completed thermal scan of roof sector B",
            telemetry: "max-temp: 31.4C; battery: 82%",
            operatorAttest: true,
          },
        },
      },
    },
    verifyRes
  );
  assert.equal(verifyRes.statusCode, 200);
  const verified = verifyRes.body.result.structuredContent;
  assert.equal(verified.task.status, "verified");
  assert.equal(verified.executionProof.proofDigest.length, 64);

  // 5. Settlement unlocks cleanly
  const settleRes = mockRes();
  await settlementHandler(
    {
      method: "POST",
      body: {
        taskId: createdTask.id,
        title: createdTask.title,
        amount: awardedTask.amount,
        awardedAgent: winningAgentId,
        proofDigest: verified.executionProof.proofDigest,
      },
    },
    settleRes
  );
  assert.equal(settleRes.statusCode, 200);
  assert.equal(settleRes.body.ok, true);
});

test("MCP rejects malformed JSON-RPC, unknown tools, and returns isError on bad arguments", async () => {
  const badRpc = mockRes();
  await mcpHandler({ method: "POST", body: { foo: "bar" } }, badRpc);
  assert.equal(badRpc.statusCode, 400);
  assert.equal(badRpc.body.error.code, -32600);

  const unknownTool = mockRes();
  await mcpHandler(
    {
      method: "POST",
      body: {
        jsonrpc: "2.0",
        id: 20,
        method: "tools/call",
        params: { name: "nonexistent_tool", arguments: {} },
      },
    },
    unknownTool
  );
  assert.equal(unknownTool.statusCode, 404);
  assert.equal(unknownTool.body.error.code, -32601);

  const badArgs = mockRes();
  await mcpHandler(
    {
      method: "POST",
      body: {
        jsonrpc: "2.0",
        id: 21,
        method: "tools/call",
        params: { name: "broadcast_task", arguments: { title: "", amount: -5 } },
      },
    },
    badArgs
  );
  assert.equal(badArgs.statusCode, 200);
  assert.equal(badArgs.body.result.isError, true);
});
