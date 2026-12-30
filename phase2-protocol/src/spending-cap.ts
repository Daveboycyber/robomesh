import type { SpendingCapConfig } from './types.ts';

export const DEFAULT_SPENDING_CAPS: SpendingCapConfig = {
  maxPerTaskUsd: 50,
  maxPerHourUsd: 200,
  maxPerRobotDayUsd: 500,
};

export interface CapCheckResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Hard Spending Cap Guard:
 * Enforces per-task, per-hour (operator), and per-day (robot) limits
 * before any escrow lock or auto-award can proceed.
 */
export class SpendingCapGuard {
  private readonly operatorHourlySpend = new Map<string, number>();
  private readonly robotDailySpend = new Map<string, number>();
  private readonly caps: SpendingCapConfig;

  constructor(caps: SpendingCapConfig = DEFAULT_SPENDING_CAPS) {
    this.caps = caps;
  }

  check(operatorId: string, robotId: string, amountUsd: number): CapCheckResult {
    if (amountUsd <= 0) {
      return { allowed: false, reason: 'Amount must be positive' };
    }
    if (amountUsd > this.caps.maxPerTaskUsd) {
      return {
        allowed: false,
        reason: `Exceeds per-task cap ($${this.caps.maxPerTaskUsd})`,
      };
    }

    const hourly = (this.operatorHourlySpend.get(operatorId) ?? 0) + amountUsd;
    if (hourly > this.caps.maxPerHourUsd) {
      return {
        allowed: false,
        reason: `Exceeds operator hourly cap ($${this.caps.maxPerHourUsd})`,
      };
    }

    const daily = (this.robotDailySpend.get(robotId) ?? 0) + amountUsd;
    if (daily > this.caps.maxPerRobotDayUsd) {
      return {
        allowed: false,
        reason: `Exceeds robot daily cap ($${this.caps.maxPerRobotDayUsd})`,
      };
    }

    return { allowed: true };
  }

  recordSpend(operatorId: string, robotId: string, amountUsd: number): void {
    this.operatorHourlySpend.set(
      operatorId,
      (this.operatorHourlySpend.get(operatorId) ?? 0) + amountUsd,
    );
    this.robotDailySpend.set(
      robotId,
      (this.robotDailySpend.get(robotId) ?? 0) + amountUsd,
    );
  }
}
