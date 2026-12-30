import test from 'node:test';
import assert from 'node:assert/strict';
import { SpendingCapGuard } from '../server/protocol/spending-cap.ts';

test('reserves within caps and resets after 1h window', () => {
  const guard = new SpendingCapGuard({ maxPerTaskUsd: 50, maxPerHourUsd: 100, maxPerRobotDayUsd: 500 });
  assert.equal(guard.reserve('op-1', 'r-1', 50, 0).allowed, true);
  assert.equal(guard.reserve('op-1', 'r-1', 50, 1000).allowed, true);
  assert.equal(guard.reserve('op-1', 'r-1', 10, 2000).allowed, false);

  // After 1 hour, operator hourly window resets
  assert.equal(guard.reserve('op-1', 'r-1', 50, 3_600_001).allowed, true);
});

test('release() frees refunded amount', () => {
  const guard = new SpendingCapGuard({ maxPerTaskUsd: 50, maxPerHourUsd: 60, maxPerRobotDayUsd: 500 });
  assert.equal(guard.reserve('op-1', 'r-1', 50, 0).allowed, true);
  assert.equal(guard.reserve('op-1', 'r-1', 20, 100).allowed, false);
  guard.release('op-1', 'r-1', 50);
  assert.equal(guard.reserve('op-1', 'r-1', 20, 200).allowed, true);
});
