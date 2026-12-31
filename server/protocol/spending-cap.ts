import { randomBytes } from "node:crypto";
import { Store } from "../store/store.js";
import type { Reservation, SpendingCapConfig } from "./types.js";

export const DEFAULT_SPENDING_CAPS: SpendingCapConfig = {
  maxPerTaskUsd: 50,
  maxPerHourUsd: 200,
  maxPerRobotDayUsd: 500,
};

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export type CapCheckResult = { allowed: true; spend: Reservation } | { allowed: false; reason: string };

/** `units` are whole millionths of a dollar, so that adding them up is exact. */
interface SpendEntry { id: string; units: number; ts: number }

class OverCap extends Error {}
const units = (usd: number) => Math.round(usd * 1e6);
const operatorKey = (operator: string) => `spend:operator:${operator}`;
const robotKey = (agentId: string) => `spend:robot:${agentId}`;

/**
 * Hard limits on what is spent without a person choosing: per job, per operator in any hour, and
 * per robot in any day. Kept in the store, so every copy of the server counts the same money.
 */
export class SpendingCapGuard {
  constructor(private readonly store: Store, private readonly caps: SpendingCapConfig = DEFAULT_SPENDING_CAPS) {}

  /** Check and set aside in one step. A refused amount is never counted. */
  async reserve(operator: string, agentId: string, amountUsd: number, nowMs = Date.now()): Promise<CapCheckResult> {
    if (!Number.isFinite(amountUsd) || units(amountUsd) <= 0) return { allowed: false, reason: "Amount must be positive" };
    if (units(amountUsd) > units(this.caps.maxPerTaskUsd)) return { allowed: false, reason: `Over the $${this.caps.maxPerTaskUsd} limit for one job` };
    const spend: Reservation = { id: randomBytes(8).toString("hex"), operator, agentId };
    const entry: SpendEntry = { id: spend.id, units: units(amountUsd), ts: nowMs };
    try {
      await this.add(operatorKey(operator), HOUR_MS, this.caps.maxPerHourUsd, entry, `Over the $${this.caps.maxPerHourUsd} limit for one hour`);
      await this.add(robotKey(agentId), DAY_MS, this.caps.maxPerRobotDayUsd, entry, `Over the $${this.caps.maxPerRobotDayUsd} a day limit for this robot`);
    } catch (error) {
      // Refused, or the store failed half way. Anything left behind only makes the limit stricter.
      await this.drop(operatorKey(operator), HOUR_MS, spend.id).catch(() => undefined);
      if (error instanceof OverCap) return { allowed: false, reason: error.message };
      throw error;
    }
    return { allowed: true, spend };
  }

  /** Free exactly this reservation. Doing it again, or after it has aged out, changes nothing. */
  async release({ id, operator, agentId }: Reservation): Promise<void> {
    await this.drop(operatorKey(operator), HOUR_MS, id);
    await this.drop(robotKey(agentId), DAY_MS, id);
  }

  /** The operator approved: the hour and the day count from now, not from when the robot was picked. */
  async confirm({ id, operator, agentId }: Reservation, nowMs = Date.now()): Promise<void> {
    for (const [key, windowMs] of [[operatorKey(operator), HOUR_MS], [robotKey(agentId), DAY_MS]] as const) {
      await this.change(key, windowMs, (list) => list.map((e) => (e.id === id ? { ...e, ts: nowMs } : e)));
    }
  }

  private add(key: string, windowMs: number, capUsd: number, entry: SpendEntry, reason: string) {
    return this.change(key, windowMs, (list) => {
      const live = list.filter((e) => entry.ts - e.ts < windowMs);
      if (live.reduce((sum, e) => sum + e.units, entry.units) > units(capUsd)) throw new OverCap(reason);
      return [...live, entry];
    });
  }
  private drop(key: string, windowMs: number, id: string) {
    return this.change(key, windowMs, (list) => list.filter((e) => e.id !== id));
  }
  private change(key: string, windowMs: number, change: (list: SpendEntry[]) => SpendEntry[]) {
    return this.store.upsert<SpendEntry[]>(key, (2 * windowMs) / 1000, () => [], change);
  }
}
