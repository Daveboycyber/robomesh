import type { Agent, NegotiationEvent, Task } from "@/types";
import { roomWords } from "./roomWords";
import { guide } from "./guide";
import type { RoomState } from "./rooms";
import type { SharedTask } from "./sharedMesh";

export type Group = "yours" | "active" | "done";
export interface JobRow { task: Task; group: Group; state: string; text: string; robot?: Agent }

const STATE: Record<Task["status"], string> = {
  open: "Getting prices", negotiating: "Getting prices", working: "Working", verified: "Check the work", settled: "Paid", refunded: "Refunded", cancelled: "Cancelled",
};
const HELD: Partial<Record<SharedTask["status"], string>> = { verified: "Money held", disputed: "Disputed", settled: "Paid", refunded: "Refunded" };

/** A job as the operator's table shows it: where it is, and whether it is waiting for them. */
export function jobRow(task: Task, agents: Agent[], held?: SharedTask): JobRow {
  const { text, yours } = guide(task, agents, held);
  const state = (held?.escrow && HELD[held.status]) || STATE[task.status];
  const over = ["Paid", "Refunded", "Cancelled"].includes(state);
  return { task, group: yours ? "yours" : over ? "done" : "active", state, text, robot: agents.find((a) => a.id === task.awardedTo) };
}

export interface Happening extends NegotiationEvent { taskId: string; title: string }
/** Everything that happened on every job, newest first. */
export const happenings = (tasks: Task[]): Happening[] =>
  // Turned round first, so that things from the same moment also end up newest first
  tasks.flatMap((t) => t.history.map((h) => ({ ...h, taskId: t.id, title: t.title })).reverse()).sort((a, b) => b.at - a.at);

/** What an encrypted room is waiting for the operator to do, if anything. */
export function roomNeeds({ status, view, server }: Pick<RoomState, "status" | "view" | "server">): string | null {
  if (status === "closed" || status === "elsewhere" || !view?.joined || view.closed) return null;
  const asking = server?.room.members.find((m) => m.state === "waiting");
  if (asking) return `${asking.name} wants to join the room.`;
  const unpaired = view.members.find((m) => !m.me && !m.paired);
  return unpaired ? `Pair with ${unpaired.name} to see its location.` : null;
}

/** The last thing each robot said in a job's encrypted room, by its name. */
export type Said = Record<string, { text: string; at: number }>;
export function lastSaid({ view, names }: Pick<RoomState, "view" | "names">): Said {
  const said: Said = {};
  const me = view?.members.find((m) => m.me)?.key;
  for (const m of view?.messages ?? []) if (m.from !== me && names[m.from]) said[names[m.from]] = { text: roomWords(m), at: m.at };
  return said;
}

export interface Doing { task: Task; text: string; at?: number }
/** What a robot is doing now on this operator's jobs: the job, and its own latest word on it. */
export function doingNow(agent: Agent, tasks: Task[], said: Record<string, Said> = {}): Doing | null {
  if (agent.status === "offline") return null;
  const job = tasks.find((t) => t.status === "working" && (t.awardedTo === agent.id || (t.part?.agentId === agent.id && t.part.state === "working")));
  if (job) {
    const word = said[job.id]?.[agent.name];
    if (word) return { task: job, ...word };
    if (job.awardedTo !== agent.id) return { task: job, text: `Helping with: ${job.part!.title}` };
    if (job.proof) return { task: job, text: "Sent its report" };
    if (job.place) return { task: job, text: `At ${job.place.name}`, at: job.place.at };
    return { task: job, text: "Started", at: job.history.filter((h) => h.type === "award").at(-1)?.at };
  }
  for (const task of tasks) {
    if (task.status !== "open" && task.status !== "negotiating") continue;
    if (task.waiting?.some((w) => w.agentId === agent.id)) return { task, text: "Working out a price" };
    const bid = task.bids.find((b) => b.agentId === agent.id && b.active);
    if (bid) return { task, text: `Asked for ${bid.amount.toFixed(2)} Pi, waiting for your answer` };
  }
  return null;
}
