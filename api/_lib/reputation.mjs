import crypto from "node:crypto";

/** Physical robot operator takes 80%; AI / Pi Node compute takes 20%. */
export const DEFAULT_PHYSICAL_SHARE = 0.8;
export const DEFAULT_COMPUTE_SHARE = 0.2;
export const DEFAULT_COMPUTE_LABEL = "Pi Node compute";

const MICRO = 1e7;

function toMicro(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) {
    throw new Error("Split amount must be a positive Pi value.");
  }
  return Math.round(n * MICRO);
}

function fromMicro(units) {
  return units / MICRO;
}

/**
 * Accepts { physicalShare, computeShare } or { physical, compute }.
 * Shares must be finite and add up to 1. Physical must be positive.
 */
export function resolveShares(input = {}) {
  const physical = Number(
    input.physicalShare ?? input.physical ?? DEFAULT_PHYSICAL_SHARE
  );
  const compute = Number(
    input.computeShare ?? input.compute ?? DEFAULT_COMPUTE_SHARE
  );
  if (!Number.isFinite(physical) || !Number.isFinite(compute)) {
    throw new Error("Split shares must be numbers.");
  }
  if (physical <= 0 || compute < 0) {
    throw new Error("Physical share must be positive and compute share non-negative.");
  }
  if (Math.abs(physical + compute - 1) > 1e-6) {
    throw new Error("Split shares must add up to 1.");
  }
  return { physical, compute };
}

/**
 * Split a settled amount into physical-operator and compute-node recipients.
 * The last recipient absorbs the rounding remainder so the parts equal the total.
 */
export function computeSplit(amount, options = {}) {
  const units = toMicro(amount);
  const shares = resolveShares(options);
  const physicalUnits = Math.round(units * shares.physical);
  const computeUnits = units - physicalUnits;
  const workerName = String(options.physicalLabel || options.workerName || "Robot operator");
  const computeLabel = String(options.computeLabel || DEFAULT_COMPUTE_LABEL);
  return {
    total: fromMicro(units),
    physicalShare: shares.physical,
    computeShare: shares.compute,
    recipients: [
      {
        role: "physical",
        label: workerName,
        agentId: options.agentId || null,
        share: shares.physical,
        pi: fromMicro(physicalUnits),
      },
      {
        role: "compute",
        label: computeLabel,
        agentId: options.computeAgentId || null,
        share: shares.compute,
        pi: fromMicro(computeUnits),
      },
    ],
  };
}

/**
 * Nudge reputation toward 5 on a verified settlement.
 * A signed execution proof is worth twice the unsigned bump.
 * Caps at 5.00. Does not invent failures.
 */
export function nextReputation(agent, { signatureVerified = false } = {}) {
  const current = Number.isFinite(Number(agent?.reputation)) ? Number(agent.reputation) : 4.5;
  const settledCount = Number(agent?.settledCount || 0) + 1;
  const signedSettlements = Number(agent?.signedSettlements || 0) + (signatureVerified ? 1 : 0);
  const bump = signatureVerified ? 0.08 : 0.04;
  const reputation = Math.min(5, Math.round((current + bump) * 100) / 100);
  return {
    reputation,
    settledCount,
    signedSettlements,
    completionRate: 1,
  };
}

function ledgerId(taskId, intentId) {
  return intentId ? `settle_${intentId}` : `settle_${taskId}`;
}

/**
 * Pure mesh transform. Idempotent: a task already settled is left alone.
 * Returns { mesh, applied, split, reputation }.
 */
export function applySettlement(mesh, input) {
  const taskId = String(input.taskId || "");
  if (!taskId) throw new Error("Task id is required to record a settlement.");
  const tasks = Array.isArray(mesh?.tasks) ? mesh.tasks : [];
  const agents = Array.isArray(mesh?.agents) ? mesh.agents : [];
  const ledger = Array.isArray(mesh?.ledger) ? mesh.ledger : [];

  const taskIndex = tasks.findIndex((t) => t.id === taskId);
  if (taskIndex === -1) {
    return { mesh, applied: false, reason: "missing" };
  }
  const task = tasks[taskIndex];
  if (task.status === "settled") {
    return { mesh, applied: false, reason: "already" };
  }

  const worker = agents.find((a) => a.id === task.awardedTo) || null;
  const workerName = worker?.name || input.awardedAgent || task.awardedTo || "Agent";
  const amount = input.amount ?? task.amount;
  const split = computeSplit(amount, {
    ...(input.split || {}),
    agentId: task.awardedTo || null,
    physicalLabel: workerName,
    workerName,
  });
  const signatureVerified = Boolean(task.executionProof?.signatureVerified);
  const reputation = worker ? nextReputation(worker, { signatureVerified }) : null;
  const at = Number(input.at || Date.now());
  const id = ledgerId(taskId, input.intentId);

  const nextAgents = agents.map((agent) =>
    agent.id === task.awardedTo && reputation ? { ...agent, ...reputation } : agent
  );
  const nextTask = {
    ...task,
    status: "settled",
    txid: input.txid || task.txid || null,
    settledAt: at,
    settlementSplit: split,
  };
  const nextTasks = tasks.map((t, i) => (i === taskIndex ? nextTask : t));
  const entry = {
    id,
    text: `${workerName} settled “${task.title}”`,
    pi: split.total,
    at,
    taskId,
    ...(input.txid ? { txid: input.txid } : {}),
    ...(input.intentId ? { intentId: input.intentId } : {}),
    splits: split.recipients,
  };

  return {
    mesh: {
      ...mesh,
      agents: nextAgents,
      tasks: nextTasks,
      ledger: [entry, ...ledger],
      updatedAt: at,
    },
    applied: true,
    split,
    reputation,
    entry,
  };
}

/** Load the shared mesh, apply the settlement, and save. Safe to call twice. */
export async function recordSettlement(input) {
  const { getSharedMesh, saveSharedMesh } = await import("./meshStore.mjs");
  const mesh = await getSharedMesh();
  const result = applySettlement(mesh, input);
  if (result.applied) {
    await saveSharedMesh(result.mesh);
  }
  return result;
}

export function newLedgerId() {
  return `l_${crypto.randomBytes(4).toString("hex")}`;
}
