export const DEFAULT_GRACE_WINDOW_MS = 90_000;
export const DEFAULT_MAX_MISSED_PINGS = 3;
export const DEFAULT_MAX_REDISPATCHES = 2;

export type SlaAction = 'ok' | 'grace_warning' | 'redispatch' | 'escalate_human';

export interface SlaState {
  jobId: string;
  missedPings: number;
  lastHeartbeatMs: number;
  redispatchCount: number;
}

/**
 * SLA & Self-Healing Re-Dispatch Evaluator:
 * Enforces the 90s + 3-missed-ping grace window before triggering
 * auto-redispatch (up to 2 times), then escalates to a human operator.
 */
export function evaluateSla(
  state: SlaState,
  nowMs: number,
  graceWindowMs = DEFAULT_GRACE_WINDOW_MS,
  maxMissedPings = DEFAULT_MAX_MISSED_PINGS,
  maxRedispatches = DEFAULT_MAX_REDISPATCHES,
): SlaAction {
  const elapsed = nowMs - state.lastHeartbeatMs;
  if (elapsed < graceWindowMs && state.missedPings < maxMissedPings) {
    return 'ok';
  }
  if (elapsed < graceWindowMs || state.missedPings < maxMissedPings) {
    return 'grace_warning';
  }
  if (state.redispatchCount < maxRedispatches) {
    return 'redispatch';
  }
  return 'escalate_human';
}
