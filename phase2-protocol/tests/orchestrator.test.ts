import test from 'node:test';
import assert from 'node:assert/strict';
import { AutoAwardEngine } from '../src/auto-award.ts';
import { SpendingCapGuard } from '../src/spending-cap.ts';
import { PiSettlementAdapter } from '../src/pi-settlement.ts';
import { ProtocolOrchestrator } from '../src/orchestrator.ts';
import type { JobSpec, RobotBid } from '../src/types.ts';

function makeOrchestrator() {
  return new ProtocolOrchestrator(
    new AutoAwardEngine(),
    new SpendingCapGuard(),
    new PiSettlementAdapter({ env: 'mock' }),
  );
}

const baseJob: JobSpec = {
  jobId: 'job-1',
  operatorId: 'op-1',
  maxBudgetUsd: 40,
  maxEtaSeconds: 300,
  slaDeadlineMs: 600_000,
};

test('auto-awards lowest qualifying bid and releases escrow on signed work report', async () => {
  const orch = makeOrchestrator();
  const bids: RobotBid[] = [
    { bidId: 'b1', jobId: 'job-1', robotId: 'r-slow', priceUsd: 30, etaSeconds: 200, reputationScore: 90, submittedAtMs: 10 },
    { bidId: 'b2', jobId: 'job-1', robotId: 'r-fast', priceUsd: 25, etaSeconds: 180, reputationScore: 85, submittedAtMs: 12 },
    { bidId: 'b3', jobId: 'job-1', robotId: 'r-over', priceUsd: 45, etaSeconds: 100, reputationScore: 99, submittedAtMs: 15 },
  ];

  const res = await orch.awardJob(baseJob, bids, 1000);
  assert.equal(res.awarded, true);
  assert.equal(res.winner?.robotId, 'r-fast');
  assert.equal(res.escrow?.status, 'locked');

  const released = await orch.completeJob('job-1', {
    jobId: 'job-1',
    robotId: 'r-fast',
    completedAtMs: 5000,
    payloadHash: 'sha256:abc',
    signature: 'sig:xyz',
  });
  assert.equal(released.status, 'released');
});

test('enforces per-task spending cap ($50 default)', async () => {
  const orch = makeOrchestrator();
  const bigJob: JobSpec = { ...baseJob, jobId: 'job-cap', maxBudgetUsd: 100 };
  const bids: RobotBid[] = [
    { bidId: 'b1', jobId: 'job-cap', robotId: 'r-1', priceUsd: 60, etaSeconds: 100, reputationScore: 95, submittedAtMs: 10 },
  ];

  const res = await orch.awardJob(bigJob, bids, 1000);
  assert.equal(res.awarded, false);
  assert.match(res.reason ?? '', /per-task cap/i);
});

test('enforces 90s + 3-ping grace window, max 2 redispatches, then escalates to human', async () => {
  const orch = makeOrchestrator();
  const bids: RobotBid[] = [
    { bidId: 'b1', jobId: 'job-sla', robotId: 'r-1', priceUsd: 20, etaSeconds: 120, reputationScore: 90, submittedAtMs: 10 },
  ];
  await orch.awardJob({ ...baseJob, jobId: 'job-sla' }, bids, 0);

  // Within grace window -> ok
  assert.equal(await orch.checkSla('job-sla', 30_000), 'ok');

  // Past 90s but < 3 missed pings -> grace_warning
  orch.recordMissedPing('job-sla');
  assert.equal(await orch.checkSla('job-sla', 95_000), 'grace_warning');

  // 3 missed pings + past 90s -> redispatch #1
  orch.recordMissedPing('job-sla');
  orch.recordMissedPing('job-sla');
  assert.equal(await orch.checkSla('job-sla', 95_000), 'redispatch');

  // Redispatch #2
  orch.recordMissedPing('job-sla');
  orch.recordMissedPing('job-sla');
  orch.recordMissedPing('job-sla');
  assert.equal(await orch.checkSla('job-sla', 200_000), 'redispatch');

  // 3rd failure -> escalate_human
  orch.recordMissedPing('job-sla');
  orch.recordMissedPing('job-sla');
  orch.recordMissedPing('job-sla');
  assert.equal(await orch.checkSla('job-sla', 310_000), 'escalate_human');
});
