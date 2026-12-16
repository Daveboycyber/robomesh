import type { Agent, ExecutionProof, LedgerEntry, Task } from "../types/index.ts";

export type SettlementLock = {
  ok: true;
  intentId: string;
  taskId: string;
  uid: string;
  amount: number;
  memo: string;
  proof: string;
};

export type SettlementResult =
  | {
      ok: true;
      error?: never;
      fulfilled?: boolean;
      already?: boolean;
      intentId?: string;
      taskId?: string;
      amount?: number;
      txid?: string;
    }
  | { ok: false; error: string };

export type AuthVerifyResult =
  | { ok: true; uid: string; username: string; verified: boolean; sessionToken: string | null }
  | { ok: false; error: string };

export type MeshSnapshot = {
  agents: Agent[];
  tasks: Task[];
  ledger: LedgerEntry[];
  updatedAt?: number;
};

async function post<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return (await response.json()) as T;
}

export function verifyPiSession(accessToken: string) {
  return post<AuthVerifyResult>("/api/auth", { accessToken });
}

export async function lockSettlement(input: {
  taskId: string;
  title: string;
  amount: number;
  awardedAgent: string;
  proofDigest?: string;
  sessionToken?: string;
}): Promise<SettlementLock | { ok: false; error: string }> {
  const result = await post<SettlementLock | { ok: false; error: string }>("/api/settlement", input);
  if (!result.ok) return { ok: false, error: result.error || "Could not lock this settlement." };
  return result;
}

export function approvePayment(paymentId: string) {
  return post<SettlementResult>("/api/approve", { paymentId });
}

export function completePayment(paymentId: string, txid: string) {
  return post<SettlementResult>("/api/complete", { paymentId, txid });
}

export function resumePayment(paymentId: string, txid?: string) {
  return post<SettlementResult>("/api/resume", { paymentId, txid });
}

export async function fetchSharedMesh(): Promise<{ ok: true; mesh: MeshSnapshot } | { ok: false }> {
  const response = await fetch("/api/mesh");
  if (!response.ok) return { ok: false };
  return (await response.json()) as { ok: true; mesh: MeshSnapshot };
}

export function syncAgentToMesh(agent: Agent) {
  return post<{ ok: boolean; mesh?: MeshSnapshot }>("/api/mesh", {
    action: "upsert_agent",
    agent,
  });
}

export function syncTaskToMesh(task: Task) {
  return post<{ ok: boolean; mesh?: MeshSnapshot }>("/api/mesh", {
    action: "upsert_task",
    task,
  });
}

export function syncSettledToMesh(input: {
  taskId: string;
  amount: number;
  txid?: string;
  intentId?: string;
}) {
  return post<{ ok: boolean; mesh?: MeshSnapshot }>("/api/mesh", {
    action: "mark_settled",
    ...input,
  });
}

export function resetSharedMeshApi() {
  return post<{ ok: boolean; mesh?: MeshSnapshot }>("/api/mesh", { action: "reset" });
}

export function submitExecutionProof(input: {
  taskId: string;
  summary: string;
  telemetry?: string;
  outputHash?: string;
  operatorAttest?: boolean;
}) {
  return post<
    | { ok: true; task: Task; executionProof: ExecutionProof }
    | { ok: false; error: string }
  >("/api/work", input);
}
