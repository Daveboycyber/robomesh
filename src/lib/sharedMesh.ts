/**
 * The mesh everyone shares, on the RoboMesh server. This browser still runs its own tasks; it
 * posts them here so agents anywhere can bid, and brings their answers back.
 */
import type { Agent, AgentRecord, Bid, LedgerEntry, Proof, Task } from "@/types";
import { isOurs } from "../data/connected";
import { approvePick, openMeshPoint, reopen, says } from "./mesh";
import { request } from "./settle";
import type { Demo } from "./storage";

interface SharedAgent {
  id: string; name: string; maker: string; role: string; capabilities: string[]; online: boolean;
  kind?: Agent["kind"];
  reputation?: { score: number | null; jobs: number };
  badges?: { signed: boolean; ownerVerified: boolean; makerVerified: boolean };
}
export interface SharedTask {
  id: string; title: string; requester: string; needs: string | null; offer: number; limit: number | null; round: number;
  status: "open" | "working" | "verified" | "disputed" | "settled" | "refunded" | "cancelled";
  bids: { agentId: string; amount: number; eta: string; round: number; at: number }[];
  proof: Proof | null;
  /** The operator's payment, held until the work is accepted */
  escrow?: { amount: number; txid: string | null; paidAt: number } | null;
  releaseAt?: number | null;
  dispute?: { reason: string; refund: number; at: number; answer: { text: string; at: number } | null } | null;
  resolution?: { refund: number; by: "agent" | "admin" | "operator" | "timeout" | "failed" | "unproven" | "changed"; at: number } | null;
  /** The last agent that won it and gave it back */
  failure?: { agentId: string; name: string; reason: string; at: number } | null;
  split?: { fee: number; owner: number; refund: number; feeBps: number; physical?: number; compute?: number } | null;
  award?: { agentId: string | null; name: string; amount: number } | null;
  /** RoboMesh picks the robot, and watches over the job */
  auto?: {
    pick: { agentId: string; name: string; amount: number; usd: number; at: number; until: number } | null;
    maxMinutes: number | null; redispatches: number;
    stalled: { reason: "offline" | "late"; at: number } | null; stopped: "no-answer" | "human" | null; waiting: string | null;
  } | null;
  /** Its robot failed while money was held: refunded, and posted again under this id with the same key */
  repostAs?: string | null;
  parentId?: string | null;
  delegatedBy?: string | null;
}
export interface SharedPlace { id: string; name: string; x: number; y: number; theta?: number | null; publishedBy: string; at: number }
export interface SharedObservation { id: string; text: string; placeId?: string | null; publishedBy: string; at: number }
export interface LearningSample { id: string; taskId: string; title: string; needs: string | null; agentId: string; summary: string; telemetry?: string; outputHash?: string; digest: string; at: number }
type Snapshot = { agents: SharedAgent[]; tasks: SharedTask[]; ledger?: LedgerEntry[]; places?: SharedPlace[]; observations?: SharedObservation[]; learning?: LearningSample[] };
export type Action =
  | { action: "ask"; limit?: number; fresh?: boolean }
  | { action: "award"; agentId: string | null; name: string; amount: number }
  | { action: "done"; summary: string }
  | { action: "reopen" }
  | { action: "cancel" }
  | { action: "approve"; agentId: string; amount: number }
  | { action: "decline"; agentId: string }
  | { action: "manual" }
  | { action: "safe" }
  | { action: "release" }
  | { action: "dispute"; reason: string; refund: number };

export const readMesh = () => request<{ ok: true } & Snapshot>("/api/mesh", undefined, 8000);
export const postTask = (task: Task) =>
  request<{ ok: true; task: SharedTask; taskKey: string }>("/api/tasks", {
    title: task.title, requester: task.requester.slice(0, 40), offer: task.amount, needs: task.needs?.slice(0, 30) ?? null,
  }, 10000);
export const actOn = (shared: NonNullable<Task["shared"]>, action: Action) =>
  request<{ ok: true; task: SharedTask }>(`/api/tasks/${encodeURIComponent(shared.id)}`, action, 10000, shared.key);

/** Have RoboMesh pick a robot. Pi says who is asking, so that the spending limits are theirs. */
export const startAuto = (shared: NonNullable<Task["shared"]>, accessToken: string, maxMinutes?: number) =>
  request<{ ok: true; task: SharedTask }>(`/api/tasks/${encodeURIComponent(shared.id)}/auto`, { key: shared.key, ...(maxMinutes ? { maxMinutes } : {}) }, 15000, accessToken);

/** Bring what happened on the shared mesh into this browser. Safe to repeat with the same news. */
export function absorb(demo: Demo, news: Snapshot): Demo {
  const holding = new Set(demo.tasks.filter((t) => t.status === "working" || t.status === "verified").map((t) => t.awardedTo));
  const agents = demo.agents
    .filter((a) => !a.shared || isOurs(a.id) || holding.has(a.id) || news.agents.some((n) => n.id === a.id))
    .map((a): Agent => {
      if (!a.shared) return a;
      const there = news.agents.find((n) => n.id === a.id);
      const online = there?.online ?? false;
      const status = !online ? "offline" : a.status === "offline" ? "idle" : a.status;
      const record = there ? recordOf(there) : a.record;
      const kind = there ? there.kind : a.kind;
      const same = status === a.status && kind === a.kind && JSON.stringify(record) === JSON.stringify(a.record);
      return same ? a : { ...a, status, record, kind };
    });
  for (const there of news.agents) {
    const { online, reputation: _, badges: __, ...card } = there;
    if (!agents.some((a) => a.id === card.id)) agents.push({ ...card, record: recordOf(there), shared: true, status: online ? "idle" : "offline", ...openMeshPoint(agents) });
  }
  const tasks = demo.tasks.map((t) => {
    const s = t.shared && news.tasks.find((n) => n.id === t.shared!.id);
    return s ? absorbTask(t, s, agents, news.tasks) : t;
  });
  const ledger = mergeLedger(demo.ledger, news.ledger);
  const same = agents.length === demo.agents.length && agents.every((a, i) => a === demo.agents[i]) && tasks.every((t, i) => t === demo.tasks[i]) && ledger === demo.ledger;
  return same ? demo : { ...demo, agents, tasks, ledger };
}

/** Shared-mesh settlements join the local ledger. Same id is never added twice. */
function mergeLedger(current: LedgerEntry[], incoming: LedgerEntry[] | undefined): LedgerEntry[] {
  if (!incoming?.length) return current;
  const known = new Set(current.map((l) => l.id));
  const fresh = incoming.filter((l) => l?.id && !known.has(l.id));
  return fresh.length ? [...fresh, ...current] : current;
}

function recordOf(a: SharedAgent): AgentRecord | undefined {
  if (!a.reputation || !a.badges) return undefined;
  return { score: a.reputation.score, jobs: a.reputation.jobs, ...a.badges };
}

function absorbTask(task: Task, s: SharedTask, agents: Agent[], news: SharedTask[]): Task {
  const name = (id: string) => agents.find((a) => a.id === id)?.name ?? "An agent";
  const failure = s.failure;
  if (s.repostAs && task.shared!.id === s.id && news.some((n) => n.id === s.repostAs)) {
    const open = reopen(task, agents);
    return { ...open, shared: { ...task.shared!, id: s.repostAs }, history: [...open.history.slice(0, -1), says("opened", `${failure?.name ?? "The robot"} could not do it (${failure?.reason ?? "it stopped"}). Your Pi goes back to you, and the job is posted again`, 1)] };
  }
  if (s.auto && s.award?.agentId && s.status === "working" && (task.status === "open" || task.status === "negotiating")) {
    return approvePick(task, { ...s.award, agentId: s.award.agentId }); // approved, but the answer got lost
  }
  if (task.status === "working" && s.status === "open" && failure && failure.agentId === task.awardedTo) {
    // The agent could not do it and gave it back: open it again, here as on the shared mesh.
    const open = reopen(task, agents);
    return { ...open, history: [...open.history.slice(0, -1), says("opened", `${failure.name} could not do it (${failure.reason.replace(/^Could not do it: /, "")}), so it is open again`, 1)] };
  }
  if (task.status === "working" && s.status === "verified" && s.proof) {
    return { ...task, status: "verified", proof: s.proof, history: [...task.history, says("done", `${name(task.awardedTo ?? "")} reported the job done`, task.round)] };
  }
  if (task.status === "verified" && !task.settlement && task.proof?.by === "operator" && s.proof?.by === "agent") {
    // The agent's own report arrived after we confirmed the work ourselves: it is the stronger one.
    return { ...task, proof: s.proof, history: [...task.history, says("done", `${name(task.awardedTo ?? "")} sent its own report`, task.round)] };
  }
  if ((task.status !== "open" && task.status !== "negotiating") || s.status !== "open") return task;
  const known = (id: string) => Math.max(0, ...task.bids.filter((b) => b.agentId === id).map((b) => b.at ?? 0));
  const fresh = s.bids.filter((b) => b.at > known(b.agentId) && b.amount <= (task.counterAmount ?? task.amount) && agents.some((a) => a.id === b.agentId));
  if (!fresh.length) return task;
  const from = new Set(fresh.map((b) => b.agentId));
  const waiting = task.waiting?.filter((w) => !from.has(w.agentId));
  return {
    ...task,
    waiting: waiting?.length ? waiting : undefined, waitUntil: waiting?.length ? task.waitUntil : undefined,
    bids: [
      ...task.bids.map((b) => (from.has(b.agentId) ? { ...b, active: false } : b)),
      ...fresh.map(({ agentId, amount, eta, at }): Bid => ({ agentId, amount, eta, at, round: task.round, active: true })),
    ],
    history: [...task.history, ...fresh.map((b) => says("bid", `${name(b.agentId)} bid ${b.amount.toFixed(2)} Pi, ${b.eta}`, task.round))],
  };
}
