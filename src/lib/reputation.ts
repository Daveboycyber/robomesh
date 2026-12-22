import type { Agent, SettlementSplit, SplitRecipient } from "../types/index.ts";

export const DEFAULT_PHYSICAL_SHARE = 0.8;
export const DEFAULT_COMPUTE_SHARE = 0.2;
export const DEFAULT_COMPUTE_LABEL = "Pi Node compute";

const MICRO = 1e7;

export function computeSplit(
  amount: number,
  options: {
    physicalShare?: number;
    computeShare?: number;
    physicalLabel?: string;
    workerName?: string;
    agentId?: string | null;
    computeLabel?: string;
    computeAgentId?: string | null;
  } = {}
): SettlementSplit {
  const total = Number(amount);
  if (!Number.isFinite(total) || total <= 0) {
    throw new Error("Split amount must be a positive Pi value.");
  }
  const physical = Number(options.physicalShare ?? DEFAULT_PHYSICAL_SHARE);
  const compute = Number(options.computeShare ?? DEFAULT_COMPUTE_SHARE);
  if (!Number.isFinite(physical) || !Number.isFinite(compute) || physical <= 0 || compute < 0) {
    throw new Error("Split shares must be positive physical and non-negative compute.");
  }
  if (Math.abs(physical + compute - 1) > 1e-6) {
    throw new Error("Split shares must add up to 1.");
  }
  const units = Math.round(total * MICRO);
  const physicalUnits = Math.round(units * physical);
  const computeUnits = units - physicalUnits;
  const recipients: SplitRecipient[] = [
    {
      role: "physical",
      label: options.physicalLabel || options.workerName || "Robot operator",
      agentId: options.agentId || null,
      share: physical,
      pi: physicalUnits / MICRO,
    },
    {
      role: "compute",
      label: options.computeLabel || DEFAULT_COMPUTE_LABEL,
      agentId: options.computeAgentId || null,
      share: compute,
      pi: computeUnits / MICRO,
    },
  ];
  return {
    total: units / MICRO,
    physicalShare: physical,
    computeShare: compute,
    recipients,
  };
}

export function nextReputation(
  agent: Agent,
  options: { signatureVerified?: boolean } = {}
): Pick<Agent, "reputation" | "settledCount" | "signedSettlements" | "completionRate"> {
  const current = Number.isFinite(Number(agent.reputation)) ? Number(agent.reputation) : 4.5;
  const settledCount = Number(agent.settledCount || 0) + 1;
  const signedSettlements = Number(agent.signedSettlements || 0) + (options.signatureVerified ? 1 : 0);
  const bump = options.signatureVerified ? 0.08 : 0.04;
  return {
    reputation: Math.min(5, Math.round((current + bump) * 100) / 100),
    settledCount,
    signedSettlements,
    completionRate: 1,
  };
}
