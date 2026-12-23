import assert from "node:assert/strict";
import { test } from "node:test";
import { seedAgents } from "../src/data/seed.ts";
import { guidedExample, withBidders } from "../src/lib/example.ts";
import * as mesh from "../src/lib/mesh.ts";
import { absorb } from "../src/lib/sharedMesh.ts";
import * as simulate from "../src/lib/simulate.ts";

const reported = () => simulate.report(mesh.award(guidedExample(), "forge", seedAgents), seedAgents);

test("the example goes from three quotes to a payout, one step at a time", () => {
  const open = guidedExample();
  assert.equal(new Set(open.bids.map((b) => seedAgents.find((a) => a.id === b.agentId).maker)).size, 3);
  assert.equal(simulate.authorize(open), open, "nothing to pay before the work");
  const done = reported();
  assert.equal(done.proof.simulated, true);
  assert.equal(done.proof.digest, undefined, "no made-up fingerprint");
  assert.equal(simulate.close(done, true), done, "nothing is paid before it is authorized");
  const held = simulate.authorize(done);
  assert.equal(held.settlement.state, "held");
  assert.equal(simulate.ledgerLine(held, "Forge"), null);
  const paid = simulate.close(held, true);
  assert.equal(paid.status, "settled");
  const { physical, compute, fee, amount } = paid.settlement;
  assert.equal(+(physical + compute + fee).toFixed(2), amount);
  assert.equal(simulate.ledgerLine(paid, "Forge").simulated, true);
});

test("rejecting the work refunds all of it", () => {
  const back = simulate.close(simulate.authorize(reported()), false);
  assert.equal(back.status, "refunded");
  assert.equal(back.settlement.refund, 1.56);
  assert.equal(simulate.close(back, true), back, "a closed task stays closed");
});

test("the example brings back bidders that left or went offline", () => {
  const agents = withBidders(seedAgents.filter((a) => a.id !== "forge").map((a) => ({ ...a, status: "offline" })));
  for (const id of ["forge", "harbor", "nimbus"]) assert.notEqual(agents.find((a) => a.id === id).status, "offline");
});

test("an agent's signed report replaces the operator's word", () => {
  const task = { ...mesh.confirmDone(mesh.award(guidedExample(), "forge", seedAgents), "ok", seedAgents), shared: { id: "ts_1", key: "k" } };
  const proof = { summary: "Signed", at: 1, by: "agent", signatureVerified: true };
  const next = absorb({ agents: seedAgents, tasks: [task], ledger: [] }, { agents: [], tasks: [{ id: "ts_1", status: "verified", proof, bids: [] }] });
  assert.equal(next.tasks[0].proof.signatureVerified, true);
});
