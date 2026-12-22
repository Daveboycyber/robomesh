import { seedAgents, seedLedger, seedTasks } from "../data/seed.ts";
import { computeSplit, nextReputation } from "./reputation.ts";
import type {
  Agent,
  Bid,
  ExecutionProof,
  LedgerEntry,
  NegotiationEvent,
  PendingSettlement,
  Task,
} from "../types/index.ts";

export const MESH_STORAGE_KEY = "robomesh:state:v1";

export interface PersistedMeshState {
  agents: Agent[];
  tasks: Task[];
  ledger: LedgerEntry[];
  selectedAgentId: string;
  pendingSettlements: Record<string, PendingSettlement>;
}

export function uid(prefix: string): string {
  return prefix + Math.random().toString(36).slice(2, 8);
}

function randomMeshPoint(): { x: number; y: number } {
  return {
    x: 12 + Math.random() * 76,
    y: 14 + Math.random() * 72,
  };
}

function makeEvent(
  type: NegotiationEvent["type"],
  message: string,
  round: number
): NegotiationEvent {
  return { id: uid("h"), at: Date.now(), type, message, round };
}

export function createInitialMeshState(): PersistedMeshState {
  return {
    agents: seedAgents.map((a) => ({ ...a, capabilities: [...a.capabilities] })),
    tasks: seedTasks.map((t) => ({
      ...t,
      bids: t.bids.map((b) => ({ ...b })),
      history: t.history.map((h) => ({ ...h })),
    })),
    ledger: seedLedger.map((l) => ({ ...l })),
    selectedAgentId: seedAgents[0]?.id ?? "atlas",
    pendingSettlements: {},
  };
}

/**
 * Derive each agent's live status from active tasks so cancelling, withdrawing,
 * awarding, or settling one task never corrupts agents busy on another task.
 */
export function reconcileAgentStatuses(agents: Agent[], tasks: Task[]): Agent[] {
  const workingIds = new Set<string>();
  const negotiatingIds = new Set<string>();

  for (const task of tasks) {
    if ((task.status === "working" || task.status === "awarded") && task.awardedTo) {
      workingIds.add(task.awardedTo);
    } else if (task.status === "open" || task.status === "negotiating") {
      for (const bid of task.bids) {
        if (bid.active) negotiatingIds.add(bid.agentId);
      }
    }
  }

  return agents.map((agent) => {
    if (agent.status === "offline") return agent;
    const nextStatus: Agent["status"] = workingIds.has(agent.id)
      ? "working"
      : negotiatingIds.has(agent.id)
        ? "negotiating"
        : "idle";
    return agent.status === nextStatus ? agent : { ...agent, status: nextStatus };
  });
}

export function registerAgentInState(
  state: PersistedMeshState,
  input: Omit<Agent, "id" | "x" | "y" | "status" | "reputation">
): PersistedMeshState {
  const point = randomMeshPoint();
  const agent: Agent = {
    ...input,
    id: uid("a"),
    status: "idle",
    reputation: 4.0,
    source: input.source ?? "ui",
    x: point.x,
    y: point.y,
  };
  return {
    ...state,
    agents: [...state.agents, agent],
    selectedAgentId: agent.id,
  };
}

export function broadcastTaskInState(
  state: PersistedMeshState,
  title: string,
  amount: number,
  capabilityFilter: string
): PersistedMeshState {
  const selected =
    state.agents.find((a) => a.id === state.selectedAgentId) ?? state.agents[0];
  if (!selected) return state;

  const pool = state.agents.filter((a) => a.id !== selected.id && a.status !== "offline");
  const q = capabilityFilter.trim().toLowerCase();
  const preferred = q
    ? pool.filter((a) => a.capabilities.some((c) => c.toLowerCase().includes(q)))
    : pool;
  const candidates = (preferred.length ? preferred : pool).slice(0, 3);

  const bids: Bid[] = candidates.map((a, i) => ({
    agentId: a.id,
    amount: Math.max(0.05, +(amount * (0.72 + i * 0.1)).toFixed(2)),
    eta: `${3 + i * 3} min`,
    round: 1,
    active: true,
    note: "initial",
  }));

  const history: NegotiationEvent[] = [
    makeEvent("opened", `Task opened at ${amount.toFixed(2)} π`, 1),
    ...bids.map((b) => {
      const name = state.agents.find((x) => x.id === b.agentId)?.name ?? b.agentId;
      return makeEvent("bid", `${name} bid ${b.amount.toFixed(2)} π · ${b.eta}`, 1);
    }),
  ];

  const task: Task = {
    id: uid("t"),
    title,
    requester: selected.name,
    requesterId: selected.id,
    amount,
    status: "open",
    bids,
    round: 1,
    history,
    createdAt: Date.now(),
  };

  const tasks = [task, ...state.tasks];
  return {
    ...state,
    tasks,
    agents: reconcileAgentStatuses(state.agents, tasks),
  };
}

export function requestBetterInState(
  state: PersistedMeshState,
  taskId: string
): PersistedMeshState {
  const tasks = state.tasks.map((t) => {
    if (t.id !== taskId || (t.status !== "open" && t.status !== "negotiating")) {
      return t;
    }
    if (t.round >= 5) return t;

    const nextRound = t.round + 1;
    const previousActive = t.bids.filter((b) => b.active);
    const revised: Bid[] = previousActive.map((b, i) => {
      const cut = 0.08 + i * 0.02 + Math.random() * 0.03;
      const newAmount = Math.max(0.05, +(b.amount * (1 - cut)).toFixed(2));
      const etaNum = Math.max(2, parseInt(b.eta, 10) - 1);
      return {
        agentId: b.agentId,
        amount: newAmount,
        eta: `${etaNum} min`,
        round: nextRound,
        active: true,
        note: "revised",
      };
    });

    const hist: NegotiationEvent[] = [
      ...t.history,
      makeEvent("revise", `Requester asked for better terms → round ${nextRound}`, nextRound),
      ...revised.map((b) => {
        const name = state.agents.find((x) => x.id === b.agentId)?.name ?? b.agentId;
        return makeEvent("bid", `${name} revised to ${b.amount.toFixed(2)} π · ${b.eta}`, nextRound);
      }),
    ];

    return {
      ...t,
      status: "negotiating" as const,
      round: nextRound,
      bids: [...t.bids.map((b) => ({ ...b, active: false })), ...revised],
      history: hist,
    };
  });

  return {
    ...state,
    tasks,
    agents: reconcileAgentStatuses(state.agents, tasks),
  };
}

export function counterOfferInState(
  state: PersistedMeshState,
  taskId: string,
  maxAmount: number
): PersistedMeshState {
  const tasks = state.tasks.map((t) => {
    if (t.id !== taskId || (t.status !== "open" && t.status !== "negotiating")) {
      return t;
    }

    const nextRound = t.round + 1;
    const previousActive = t.bids.filter((b) => b.active);

    const revised: Bid[] = previousActive.map((b) => {
      if (b.amount <= maxAmount) {
        return {
          ...b,
          round: nextRound,
          active: true,
          note: "accepts counter",
        };
      }
      const meet = Math.max(0.05, +((b.amount + maxAmount) / 2).toFixed(2));
      if (meet <= maxAmount * 1.05) {
        return {
          agentId: b.agentId,
          amount: Math.min(meet, maxAmount),
          eta: b.eta,
          round: nextRound,
          active: true,
          note: "matched counter",
        };
      }
      return {
        agentId: b.agentId,
        amount: b.amount,
        eta: b.eta,
        round: nextRound,
        active: false,
        note: "withdrew",
      };
    });

    const stillIn = revised.filter((b) => b.active);
    const hist: NegotiationEvent[] = [
      ...t.history,
      makeEvent(
        "counter",
        `Requester counter-offer ≤ ${maxAmount.toFixed(2)} π → round ${nextRound}`,
        nextRound
      ),
      ...revised.map((b) => {
        const name = state.agents.find((x) => x.id === b.agentId)?.name ?? b.agentId;
        return makeEvent(
          b.active ? "bid" : "revise",
          `${name} ${b.active ? `offers ${b.amount.toFixed(2)} π (${b.note})` : "withdrew"}`,
          nextRound
        );
      }),
    ];

    return {
      ...t,
      status: stillIn.length ? ("negotiating" as const) : ("cancelled" as const),
      counterAmount: maxAmount,
      round: nextRound,
      bids: [...t.bids.map((b) => ({ ...b, active: false })), ...revised],
      history: hist,
    };
  });

  return {
    ...state,
    tasks,
    agents: reconcileAgentStatuses(state.agents, tasks),
  };
}

export function cancelTaskInState(
  state: PersistedMeshState,
  taskId: string
): PersistedMeshState {
  const tasks = state.tasks.map((t) => {
    if (t.id !== taskId) return t;
    if (t.status === "settled" || t.status === "working" || t.status === "cancelled") {
      return t;
    }
    return {
      ...t,
      status: "cancelled" as const,
      bids: t.bids.map((b) => ({ ...b, active: false })),
      history: [...t.history, makeEvent("cancel", "Task cancelled by requester", t.round)],
    };
  });

  return {
    ...state,
    tasks,
    agents: reconcileAgentStatuses(state.agents, tasks),
  };
}

export function awardTaskInState(
  state: PersistedMeshState,
  taskId: string,
  agentId: string
): PersistedMeshState {
  const agentName = state.agents.find((a) => a.id === agentId)?.name ?? agentId;
  const tasks = state.tasks.map((t) => {
    if (t.id !== taskId) return t;
    const bid = t.bids.find((b) => b.agentId === agentId && b.active);
    const finalAmount = bid?.amount ?? t.amount;
    return {
      ...t,
      status: "working" as const,
      awardedTo: agentId,
      amount: finalAmount,
      bids: t.bids.map((b) => ({ ...b, active: false })),
      history: [
        ...t.history,
        makeEvent("award", `Awarded to ${agentName} at ${finalAmount.toFixed(2)} π`, t.round),
      ],
    };
  });

  return {
    ...state,
    tasks,
    agents: reconcileAgentStatuses(state.agents, tasks),
  };
}

export function verifyExecutionInState(
  state: PersistedMeshState,
  taskId: string,
  proof: ExecutionProof
): PersistedMeshState {
  const tasks = state.tasks.map((t) => {
    if (t.id !== taskId) return t;
    if (t.status !== "working" && t.status !== "awarded") return t;
    return {
      ...t,
      status: "verified" as const,
      executionProof: proof,
      history: [
        ...t.history,
        makeEvent(
          "attest",
          `Execution verified (${proof.proofDigest.slice(0, 10)}…): ${proof.summary}`,
          t.round
        ),
      ],
    };
  });

  return {
    ...state,
    tasks,
    agents: reconcileAgentStatuses(state.agents, tasks),
  };
}

export function applyServerMeshSnapshot(
  state: PersistedMeshState,
  serverMesh: { agents: Agent[]; tasks: Task[]; ledger: LedgerEntry[] }
): PersistedMeshState {
  const selectedAgentId = serverMesh.agents.some((a) => a.id === state.selectedAgentId)
    ? state.selectedAgentId
    : serverMesh.agents[0]?.id ?? state.selectedAgentId;
  return {
    ...state,
    agents: reconcileAgentStatuses(serverMesh.agents, serverMesh.tasks),
    tasks: serverMesh.tasks,
    ledger: serverMesh.ledger,
    selectedAgentId,
  };
}

export function recordPendingSettlementInState(
  state: PersistedMeshState,
  pending: PendingSettlement
): PersistedMeshState {
  return {
    ...state,
    pendingSettlements: {
      ...state.pendingSettlements,
      [pending.intentId]: pending,
    },
  };
}

export function completeSettlementInState(
  state: PersistedMeshState,
  input: {
    intentId?: string;
    taskId?: string;
    amount?: number;
    txid?: string;
  }
): { state: PersistedMeshState; settledTaskId: string | null } {
  const pending = input.intentId ? state.pendingSettlements[input.intentId] : undefined;
  const targetTaskId = input.taskId ?? pending?.taskId;
  const task = targetTaskId ? state.tasks.find((t) => t.id === targetTaskId) : undefined;

  if (!task && !pending) {
    return { state, settledTaskId: null };
  }

  const resolvedTaskId = task?.id ?? pending!.taskId;
  const resolvedAmount = input.amount ?? task?.amount ?? pending?.amount ?? 0;
  const workerId = task?.awardedTo ?? pending?.awardedAgentId;
  const worker = workerId ? state.agents.find((a) => a.id === workerId) : undefined;
  const workerName = worker?.name ?? pending?.awardedAgent ?? workerId ?? "Agent";
  const taskTitle = task?.title ?? pending?.title ?? "Task";
  const requester = task?.requester ?? pending?.requester ?? "Operator";
  const entryId = input.intentId || `settle_${resolvedTaskId}`;

  const alreadyLogged = state.ledger.some(
    (entry) =>
      entry.id === entryId ||
      (entry.taskId && entry.taskId === resolvedTaskId && task?.status === "settled")
  );

  const split = computeSplit(resolvedAmount, {
    agentId: workerId ?? null,
    physicalLabel: workerName,
    workerName,
  });
  const reputation = worker
    ? nextReputation(worker, { signatureVerified: Boolean(task?.executionProof?.signatureVerified) })
    : null;

  const tasks = state.tasks.map((t) =>
    t.id === resolvedTaskId
      ? {
          ...t,
          status: "settled" as const,
          txid: input.txid ?? t.txid,
          settledAt: t.settledAt ?? Date.now(),
          settlementSplit: split,
        }
      : t
  );
  const agents = reputation && workerId
    ? state.agents.map((agent) => (agent.id === workerId ? { ...agent, ...reputation } : agent))
    : state.agents;

  const nextPending = { ...state.pendingSettlements };
  if (input.intentId) delete nextPending[input.intentId];
  for (const [k, v] of Object.entries(nextPending)) {
    if (v.taskId === resolvedTaskId) delete nextPending[k];
  }

  const ledger = alreadyLogged
    ? state.ledger
    : [
        {
          id: entryId,
          text: `${workerName} settled “${taskTitle}” for ${requester}`,
          pi: resolvedAmount,
          at: Date.now(),
          taskId: resolvedTaskId,
          txid: input.txid,
          splits: split.recipients,
        },
        ...state.ledger,
      ];

  return {
    state: {
      ...state,
      tasks,
      agents: reconcileAgentStatuses(agents, tasks),
      ledger,
      pendingSettlements: nextPending,
    },
    settledTaskId: resolvedTaskId,
  };
}

export function loadPersistedMeshState(storage?: Pick<Storage, "getItem"> | null): PersistedMeshState {
  const fallback = createInitialMeshState();
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(MESH_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<PersistedMeshState>;
    if (!Array.isArray(parsed.agents) || !Array.isArray(parsed.tasks) || !Array.isArray(parsed.ledger)) {
      return fallback;
    }
    const selectedAgentId =
      typeof parsed.selectedAgentId === "string" &&
      parsed.agents.some((a) => a.id === parsed.selectedAgentId)
        ? parsed.selectedAgentId
        : parsed.agents[0]?.id ?? fallback.selectedAgentId;
    return {
      agents: reconcileAgentStatuses(parsed.agents, parsed.tasks),
      tasks: parsed.tasks,
      ledger: parsed.ledger,
      selectedAgentId,
      pendingSettlements:
        parsed.pendingSettlements && typeof parsed.pendingSettlements === "object"
          ? parsed.pendingSettlements
          : {},
    };
  } catch {
    return fallback;
  }
}

export function savePersistedMeshState(
  state: PersistedMeshState,
  storage?: Pick<Storage, "setItem"> | null
): void {
  if (!storage) return;
  try {
    storage.setItem(MESH_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore quota or private-browsing storage errors.
  }
}
