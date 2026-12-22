import test from "node:test";
import assert from "node:assert/strict";

const {
  DEFAULT_PHYSICAL_SHARE,
  DEFAULT_COMPUTE_SHARE,
  applySettlement,
  computeSplit,
  nextReputation,
  resolveShares,
} = await import("../api/_lib/reputation.mjs");

function meshFixture() {
  return {
    agents: [
      {
        id: "nimbus",
        name: "Nimbus",
        maker: "Fieldline",
        role: "Ag survey drone",
        capabilities: ["aerial"],
        status: "working",
        reputation: 4.4,
        settledCount: 2,
        signedSettlements: 1,
      },
    ],
    tasks: [
      {
        id: "t2",
        title: "Scan plot 12 soil moisture",
        requester: "Nimbus",
        amount: 1.2,
        status: "verified",
        awardedTo: "nimbus",
        executionProof: { signatureVerified: true, proofDigest: "abc" },
      },
    ],
    ledger: [],
  };
}

test("default split is 80% operator and 20% compute, and the parts equal the total", () => {
  const split = computeSplit(1.2);
  assert.equal(split.physicalShare, DEFAULT_PHYSICAL_SHARE);
  assert.equal(split.computeShare, DEFAULT_COMPUTE_SHARE);
  assert.equal(split.total, 1.2);
  assert.equal(split.recipients[0].role, "physical");
  assert.equal(split.recipients[0].pi, 0.96);
  assert.equal(split.recipients[1].role, "compute");
  assert.equal(split.recipients[1].label, "Pi Node compute");
  assert.equal(split.recipients[1].pi, 0.24);
  const sum = split.recipients.reduce((n, r) => n + r.pi, 0);
  assert.equal(Math.round(sum * 1e7) / 1e7, 1.2);
});

test("custom shares are accepted only when they add up to 1", () => {
  const split = computeSplit(5, { physicalShare: 0.7, computeShare: 0.3, computeLabel: "OM1 node" });
  assert.equal(split.recipients[0].pi, 3.5);
  assert.equal(split.recipients[1].pi, 1.5);
  assert.equal(split.recipients[1].label, "OM1 node");
  assert.throws(() => resolveShares({ physicalShare: 0.6, computeShare: 0.6 }));
  assert.throws(() => resolveShares({ physicalShare: 0, computeShare: 1 }));
  assert.throws(() => computeSplit(0));
});

test("reputation rises on a verified settlement and caps at 5", () => {
  const signed = nextReputation({ reputation: 4.4, settledCount: 2, signedSettlements: 1 }, { signatureVerified: true });
  assert.equal(signed.reputation, 4.48);
  assert.equal(signed.settledCount, 3);
  assert.equal(signed.signedSettlements, 2);
  assert.equal(signed.completionRate, 1);

  const unsigned = nextReputation({ reputation: 4.4 }, { signatureVerified: false });
  assert.equal(unsigned.reputation, 4.44);
  assert.equal(unsigned.signedSettlements, 0);

  const capped = nextReputation({ reputation: 4.97 }, { signatureVerified: true });
  assert.equal(capped.reputation, 5);
});

test("applySettlement writes the split, bumps the worker, and does not apply twice", () => {
  const first = applySettlement(meshFixture(), {
    taskId: "t2",
    amount: 1.2,
    txid: "tx_abc",
    intentId: "intent_1",
    at: 1_700_000_000_000,
  });
  assert.equal(first.applied, true);
  assert.equal(first.mesh.tasks[0].status, "settled");
  assert.equal(first.mesh.tasks[0].settlementSplit.recipients[0].pi, 0.96);
  assert.equal(first.mesh.tasks[0].settlementSplit.recipients[1].pi, 0.24);
  assert.equal(first.mesh.agents[0].reputation, 4.48);
  assert.equal(first.mesh.agents[0].settledCount, 3);
  assert.equal(first.mesh.ledger.length, 1);
  assert.equal(first.mesh.ledger[0].pi, 1.2);
  assert.equal(first.mesh.ledger[0].txid, "tx_abc");
  assert.equal(first.mesh.ledger[0].splits.length, 2);

  const second = applySettlement(first.mesh, { taskId: "t2", amount: 1.2, txid: "tx_abc" });
  assert.equal(second.applied, false);
  assert.equal(second.reason, "already");
  assert.equal(second.mesh.agents[0].reputation, 4.48);
  assert.equal(second.mesh.ledger.length, 1);
});

test("applySettlement leaves the mesh alone when the task is missing", () => {
  const result = applySettlement(meshFixture(), { taskId: "missing", amount: 1 });
  assert.equal(result.applied, false);
  assert.equal(result.reason, "missing");
  assert.equal(result.mesh.tasks[0].status, "verified");
});
