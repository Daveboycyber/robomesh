import type { SpendingCapConfig } from './types.ts';

export const DEFAULT_SPENDING_CAPS: SpendingCapConfig = {
  maxPerTaskUsd: 50,
  maxPerHourUsd: 200,
  maxPerRobotDayUsd: 500,
};

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export interface CapCheckResult {
  allowed: boolean;
  reason?: string;
}

interface SpendEntry {
  amount: number;
  ts: number;
}

/**
 * Hard Spending Cap Guard with sliding 1h/24h windows, atomic reserve,
 * and refund release.
 */
export class SpendingCapGuard {
  private readonly operatorHourly = new Map<string, SpendEntry[]>();
  private readonly robotDaily = new Map<string, SpendEntry[]>();
  private readonly caps: SpendingCapConfig;

  constructor(caps: SpendingCapConfig = DEFAULT_SPENDING_CAPS) {
    this.caps = caps;
  }

  private prune(entries: SpendEntry[], windowMs: number, nowMs: number): SpendEntry[] {
    return entries.filter((e) => nowMs - e.ts < windowMs);
  }

  private sum(entries: SpendEntry[]): number {
    return entries.reduce((acc, e) => acc + e.amount, 0);
  }

  reserve(operatorId: string, robotId: string, amountUsd: number, nowMs = Date.now()): CapCheckResult {
    if (!Number.isFinite(amountUsd) || amountUsd <= 0) {
      return { allowed: false, reason: 'Amount must be positive' };
    }
    if (amountUsd > this.caps.maxPerTaskUsd) {
      return { allowed: false, reason: `Exceeds per-task cap ($${this.caps.maxPerTaskUsd})` };
    }

    const opEntries = this.prune(this.operatorHourly.get(operatorId) ?? [], HOUR_MS, nowMs);
    if (this.sum(opEntries) + amountUsd > this.caps.maxPerHourUsd) {
      return { allowed: false, reason: `Exceeds operator hourly cap ($${this.caps.maxPerHourUsd})` };
    }

    const robEntries = this.prune(this.robotDaily.get(robotId) ?? [], DAY_MS, nowMs);
    if (this.sum(robEntries) + amountUsd > this.caps.maxPerRobotDayUsd) {
      return { allowed: false, reason: `Exceeds robot daily cap ($${this.caps.maxPerRobotDayUsd})` };
    }

    opEntries.push({ amount: amountUsd, ts: nowMs });
    robEntries.push({ amount: amountUsd, ts: nowMs });
    this.operatorHourly.set(operatorId, opEntries);
    this.robotDaily.set(robotId, robEntries);
    return { allowed: true };
  }

  release(operatorId: string, robotId: string, amountUsd: number): void {
    const deduct = (map: Map<string, SpendEntry[]>, key: string) => {
      const list = map.get(key);
      if (!list) return;
      let rem = amountUsd;
      for (let i = list.length - 1; i >= 0 && rem > 0; i--) {
        if (list[i].amount <= rem) {
          rem -= list[i].amount;
          list.splice(i, 1);
        } else {
          list[i].amount -= rem;
          rem = 0;
        }
      }
      map.set(key, list);
    };
    deduct(this.operatorHourly, operatorId);
    deduct(this.robotDaily, robotId);
  }
}
