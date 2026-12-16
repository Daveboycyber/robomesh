import test from "node:test";
import assert from "node:assert/strict";
import {
  applyServerMeshSnapshot,
  awardTaskInState,
  broadcastTaskInState,
  cancelTaskInState,
  completeSettlementInState,
  counterOfferInState,
  createInitialMeshState,
  loadPersistedMeshState,
  recordPendingSettlementInState,
  requestBetterInState,
  savePersistedMeshState,
  verifyExecutionInState,
} from "../src/lib/mesh.ts";

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

test("cancelTask preserves negotiating status for agents active on another task", () => {
  let state = createInitialMeshState();
  // Seed task t1 has active bids from forge and harbor.
  // Broadcast a second task from atlas so forge/harbor/nimbus are bidding on it too.
  state = broadcastTaskInState(state, "Second task", 2.0, "");
  const secondTaskId = state.tasks[0].id;

  // Cancel only the first task t1
  state = cancelTaskInState(state, "t1");
  const forge = state.agents.find((a) => a.id === "forge");
  assert.equal(forge?.status, "negotiating");

  // Cancel the second task; now forge has no active bids and becomes idle
  state = cancelTaskInState(state, secondTaskId);
  const forgeAfter = state.agents.find((a) => a.id === "forge");
  assert.equal(forgeAfter?.status, "idle");
});

test("awardTask logs agent name and settles cleanly with txid", () => {
  let state = createInitialMeshState();
  state = requestBetterInState(state, "t1");
  assert.equal(state.tasks.find((t) => t.id === "t1")?.round, 2);

  state = awardTaskInState(state, "t1", "forge");
  const awarded = state.tasks.find((t) => t.id === "t1");
  assert.equal(awarded?.status, "working");
  assert.equal(awarded?.awardedTo, "forge");
  assert.ok(awarded?.history.some((h) => h.type === "award" && h.message.includes("Forge")));

  state = recordPendingSettlementInState(state, {
    intentId: "intent-abc",
    taskId: "t1",
    title: awarded.title,
    requester: awarded.requester,
    awardedAgentId: "forge",
    awardedAgent: "Forge",
    amount: awarded.amount,
    createdAt: Date.now(),
  });

  const settled = completeSettlementInState(state, {
    intentId: "intent-abc",
    txid: "pi-tx-1234567890abcdef",
  });
  assert.equal(settled.settledTaskId, "t1");
  const settledTask = settled.state.tasks.find((t) => t.id === "t1");
  assert.equal(settledTask?.status, "settled");
  assert.equal(settledTask?.txid, "pi-tx-1234567890abcdef");
  assert.equal(settled.state.agents.find((a) => a.id === "forge")?.status, "idle");
  assert.equal(settled.state.ledger[0].txid, "pi-tx-1234567890abcdef");
  assert.deepEqual(settled.state.pendingSettlements, {});
});

test("counterOffer cancels task and frees agents if all withdraw", () => {
  let state = createInitialMeshState();
  state = counterOfferInState(state, "t1", 0.05);
  const t1 = state.tasks.find((t) => t.id === "t1");
  assert.equal(t1?.status, "cancelled");
  assert.equal(state.agents.find((a) => a.id === "forge")?.status, "idle");
  assert.equal(state.agents.find((a) => a.id === "harbor")?.status, "idle");
});

test("persisted state survives save/load roundtrip", () => {
  const storage = makeMemoryStorage();
  let state = createInitialMeshState();
  state = broadcastTaskInState(state, "Persist test", 1.5, "");
  savePersistedMeshState(state, storage);

  const loaded = loadPersistedMeshState(storage);
  assert.equal(loaded.tasks[0].title, "Persist test");
  assert.equal(loaded.tasks.length, state.tasks.length);
});

test("verifyExecution transitions working task to verified and frees agent", () => {
  let state = createInitialMeshState();
  state = awardTaskInState(state, "t1", "forge");
  assert.equal(state.agents.find((a) => a.id === "forge")?.status, "working");

  state = verifyExecutionInState(state, "t1", {
    agentId: "forge",
    summary: "Pallet A-14 placed in bay 3",
    telemetry: "dock-sensor: locked",
    proofDigest: "abc1234567890def",
    verifiedAt: Date.now(),
    source: "operator",
  });

  const verified = state.tasks.find((t) => t.id === "t1");
  assert.equal(verified?.status, "verified");
  assert.equal(verified?.executionProof?.proofDigest, "abc1234567890def");
  assert.equal(state.agents.find((a) => a.id === "forge")?.status, "idle");
});

test("applyServerMeshSnapshot updates tasks and keeps valid selectedAgentId", () => {
  const local = createInitialMeshState();
  const next = applyServerMeshSnapshot(local, {
    agents: local.agents,
    tasks: [],
    ledger: local.ledger,
  });
  assert.equal(next.tasks.length, 0);
  assert.equal(next.selectedAgentId, local.selectedAgentId);
});
