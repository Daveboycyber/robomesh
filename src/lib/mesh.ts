/**
 * The rules of the mesh, as plain functions: who is asked, who answers, what happens when
 * they do not. Nothing here touches React or the network.
 */
import type { Agent, Bid, NegotiationEvent, Task } from "@/types";
import type { BidReply } from "./agentLink";

export const MAX_ROUNDS = 5;
export const REPLY_WINDOW_MS = 6000;
/** Agents on the shared mesh check for work every few seconds, so they get longer. */
const SHARED_WINDOW_MS = 12000;
export const MIN_PI = 0.05;
export const MAX_PI = 10000;

const uid = (prefix: string) => prefix + Math.random().toString(36).slice(2, 10);
const money = (n: number) => `${n.toFixed(2)} Pi`;
const round2 = (n: number) => Math.max(MIN_PI, +n.toFixed(2));
export const isOpen = (t: Task) => t.status === "open" || t.status === "negotiating";
const nameOf = (agents: Agent[], id: string) => agents.find((a) => a.id === id)?.name ?? "An agent";

export function says(type: NegotiationEvent["type"], message: string, round: number): NegotiationEvent {
  return { id: uid("h"), at: Date.now(), type, message, round };
}

/** An agent's status follows from its jobs, so it can never be left stuck. Offline is set by hand. */
export function withStatus(agents: Agent[], tasks: Task[]): Agent[] {
  const working = new Set<string>(), bidding = new Set<string>();
  for (const t of tasks) {
    if (t.status === "working" && t.awardedTo) working.add(t.awardedTo);
    if (t.status === "working" && t.part?.state === "working") working.add(t.part.agentId);
    if (isOpen(t)) t.bids.forEach((b) => b.active && bidding.add(b.agentId));
  }
  return agents.map((a) => {
    const status = a.status === "offline" ? "offline"
      : working.has(a.id) ? "working" : bidding.has(a.id) ? "negotiating" : "idle";
    return a.status === status ? a : { ...a, status };
  });
}

/** Decides its own prices, rather than being simulated here. */
export const isLive = (a: Agent) => !!(a.endpoint || a.shared);
export const canAnswer = (a: Agent) => a.status === "idle" || a.status === "negotiating";

/** Who is asked for a price: every connected agent that can answer, and up to three others, free ones first. */
export function asked(agents: Agent[], requester: { id?: string; name: string }, need = ""): Agent[] {
  const q = need.trim().toLowerCase();
  return agents
    .filter((a) => a.id !== requester.id && a.name !== requester.name)
    .filter((a) => !q || a.capabilities.some((c) => c.toLowerCase().includes(q)))
    .sort((a, b) => Number(canAnswer(b)) - Number(canAnswer(a)))
    .filter((a, _, all) => (a.shared ? canAnswer(a) : all.filter((x) => !x.shared).indexOf(a) < 3));
}

/** Busy and offline agents are asked too, but will not answer. */
function invite(task: Task, agents: Agent[], now: number): Pick<Task, "waiting" | "waitUntil"> {
  const pool = asked(agents, { id: task.requesterId, name: task.requester }, task.needs);
  return {
    waiting: pool.map((a, i) => ({
      agentId: a.id,
      ...(isLive(a) && canAnswer(a) ? { remote: true } : {}),
      replyAt: canAnswer(a) && !isLive(a) ? now + 700 + i * 800 + Math.random() * 500 : null,
    })),
    waitUntil: now + (pool.some((a) => a.shared) ? SHARED_WINDOW_MS : REPLY_WINDOW_MS),
  };
}

export function matching(agents: Agent[], requesterId: string, need: string) {
  const q = need.trim().toLowerCase();
  // A real agent that is away is not asked, so it does not count.
  return agents.filter((a) => a.id !== requesterId && !(a.shared && a.status === "offline") && (!q || a.capabilities.some((c) => c.toLowerCase().includes(q))));
}

export function openTask(title: string, offer: number, requester: Agent, need: string, agents: Agent[], now = Date.now()): Task {
  const task: Task = {
    id: uid("t"), title, requester: requester.name, requesterId: requester.id,
    amount: offer, offer, status: "open", bids: [], round: 1, createdAt: now,
    needs: need.trim().toLowerCase() || undefined,
    history: [says("opened", `Task opened at ${money(offer)}`, 1)],
  };
  return { ...task, ...invite(task, agents, now) };
}

/** Deliver answers that are due, and give up on agents that stayed silent. */
export function tick(task: Task, agents: Agent[], now: number): Task {
  if (!task.waiting?.length || !isOpen(task)) return task;
  const over = now >= (task.waitUntil ?? 0);
  const online = (id: string) => agents.some((a) => a.id === id && canAnswer(a));
  const due = task.waiting.filter((w) => w.replyAt !== null && w.replyAt <= now && online(w.agentId));
  if (!due.length && !over) return task;

  const left = task.waiting.filter((w) => !due.includes(w));
  const already = task.bids.filter((b) => b.active).length;
  const bids: Bid[] = due.map((w, i) => ({
    agentId: w.agentId,
    amount: round2(task.amount * (0.72 + (already + i) * 0.1)),
    eta: `${3 + (already + i) * 3} min`,
    round: task.round, active: true,
  }));
  const history = [
    ...task.history,
    ...bids.map((b) => says("bid", `${nameOf(agents, b.agentId)} bid ${money(b.amount)}, ${b.eta}`, task.round)),
    ...(over ? left.map((w) => {
      const a = agents.find((x) => x.id === w.agentId);
      const why = a?.status === "offline" ? "is offline" : a?.status === "working" ? "is busy with another job" : "did not answer in time";
      return says("silent", `${a?.name ?? "An agent"} ${why}`, task.round);
    }) : []),
  ];
  return { ...task, bids: [...task.bids, ...bids], history, waiting: over || !left.length ? undefined : left, waitUntil: over || !left.length ? undefined : task.waitUntil };
}

/** Record what a real agent answered. Late answers, and answers to a closed task, are ignored. */
export function deliver(task: Task, agentId: string, round: number, reply: BidReply, agents: Agent[]): Task {
  const asked = task.waiting?.find((w) => w.remote && w.agentId === agentId);
  if (!asked || !isOpen(task) || task.round !== round) return task;
  const left = task.waiting!.filter((w) => w !== asked);
  const base = { ...task, waiting: left.length ? left : undefined, waitUntil: left.length ? task.waitUntil : undefined };
  const name = nameOf(agents, agentId);
  const say = (type: NegotiationEvent["type"], message: string, bids = task.bids): Task =>
    ({ ...base, bids, history: [...task.history, says(type, message, round)] });

  if (reply.kind === "lost") return say("silent", `${name} ${reply.why}`);
  const without = task.bids.map((b) => (b.agentId === agentId ? { ...b, active: false } : b));
  if (reply.kind === "decline") return say("revise", `${name} declined`, without);
  const { amount, eta } = reply.bid;
  const limit = asked.limit ?? task.amount;
  if (amount > limit) return say("revise", `${name} asked for ${money(amount)}, over the ${money(limit)} limit`, asked.limit ? without : task.bids);
  return say("bid", `${name} bid ${money(amount)}, ${eta}`, [...without, { agentId, amount, eta, round, active: true }]);
}

/** Real agents are asked again over the network; their current bid stands until they answer. */
function askRemotes(active: Bid[], agents: Agent[], limit?: number): Pick<Task, "waiting" | "waitUntil"> {
  const remotes = active.filter((b) => agents.some((a) => a.id === b.agentId && isLive(a)));
  if (!remotes.length) return {};
  return {
    waiting: remotes.map((b) => ({ agentId: b.agentId, replyAt: null, remote: true, limit })),
    waitUntil: Date.now() + (remotes.some((b) => agents.some((a) => a.id === b.agentId && a.shared)) ? SHARED_WINDOW_MS : REPLY_WINDOW_MS),
  };
}
const isRemote = (agents: Agent[], id: string) => agents.some((a) => a.id === id && isLive(a));

/** Try again after nobody answered, or after every bidder left. */
export function askAgain(task: Task, agents: Agent[], now = Date.now()): Task {
  if (!isOpen(task) || task.waiting?.length) return task;
  return {
    ...task, ...invite(task, agents, now), status: "open",
    counterAmount: undefined,
    bids: task.bids.map((b) => ({ ...b, active: false })),
    history: [...task.history, says("opened", `Asked the mesh again at ${money(task.amount)}`, task.round)],
  };
}

export function requestBetter(task: Task, agents: Agent[]): Task {
  const active = task.bids.filter((b) => b.active);
  if (!isOpen(task) || task.waiting?.length || task.round >= MAX_ROUNDS || !active.length) return task;
  const round = task.round + 1;
  const revised: Bid[] = active.map((b, i) => isRemote(agents, b.agentId) ? b : ({
    ...b, round,
    amount: round2(b.amount * (1 - (0.08 + i * 0.02 + Math.random() * 0.03))),
    eta: `${Math.max(2, parseInt(b.eta, 10) - 1)} min`,
  }));
  return {
    ...task, ...askRemotes(active, agents), status: "negotiating", round,
    bids: [...task.bids.map((b) => ({ ...b, active: false })), ...revised],
    history: [
      ...task.history,
      says("revise", `${task.requester} asked for better terms`, round),
      ...revised.filter((b) => !isRemote(agents, b.agentId)).map((b) => says("bid", `${nameOf(agents, b.agentId)} revised to ${money(b.amount)}, ${b.eta}`, round)),
    ],
  };
}

/** Agents meet the limit if they are within about 10% of it, and withdraw if not. */
export function counterOffer(task: Task, limit: number, agents: Agent[]): Task {
  const active = task.bids.filter((b) => b.active);
  if (!isOpen(task) || task.waiting?.length || task.round >= MAX_ROUNDS || !active.length) return task;
  const round = task.round + 1;
  const asked = active.filter((b) => b.amount > limit && isRemote(agents, b.agentId));
  const revised: Bid[] = active.filter((b) => !asked.includes(b)).map((b) => {
    if (b.amount <= limit) return { ...b, round };
    if ((b.amount + limit) / 2 <= limit * 1.05) return { ...b, amount: round2(limit), round };
    return { ...b, round, active: false };
  });
  return {
    ...task, ...askRemotes(asked, agents, limit), status: "negotiating", round, counterAmount: limit,
    bids: [...task.bids.map((b) => ({ ...b, active: false })), ...revised],
    history: [
      ...task.history,
      says("counter", `${task.requester} will pay ${money(limit)} at most`, round),
      ...revised.map((b) => says(b.active ? "bid" : "revise",
        b.active ? `${nameOf(agents, b.agentId)} offers ${money(b.amount)}` : `${nameOf(agents, b.agentId)} withdrew`, round)),
    ],
  };
}

export function award(task: Task, agentId: string, agents: Agent[]): Task {
  const bid = task.bids.find((b) => b.agentId === agentId && b.active);
  if (!isOpen(task) || !bid) return task;
  return {
    ...task, status: "working", awardedTo: agentId, offer: task.offer ?? task.amount, amount: bid.amount,
    waiting: undefined, waitUntil: undefined,
    bids: task.bids.map((b) => ({ ...b, active: false })),
    history: [...task.history, says("award", `Awarded to ${nameOf(agents, agentId)} at ${money(bid.amount)}`, task.round)],
  };
}

/** The operator approved the robot RoboMesh picked. Its bid may not have reached this browser yet. */
export function approvePick(task: Task, { agentId, name, amount }: { agentId: string; name: string; amount: number }): Task {
  if (!isOpen(task)) return task;
  return {
    ...task, status: "working", awardedTo: agentId, offer: task.offer ?? task.amount, amount,
    waiting: undefined, waitUntil: undefined,
    bids: task.bids.map((b) => ({ ...b, active: false })),
    history: [...task.history, says("award", `RoboMesh picked ${name} at ${money(amount)}, and you approved it`, task.round)],
  };
}

/** The operator confirms the work, when the agent has no way to report it itself. */
export function confirmDone(task: Task, note: string, agents: Agent[]): Task {
  if (task.status !== "working") return task;
  const summary = note.trim() || `${nameOf(agents, task.awardedTo ?? "")} finished the job`;
  return {
    ...task, status: "verified", proof: { summary, at: Date.now(), by: "operator" },
    history: [...task.history, says("done", `${task.requester} confirmed the work is done`, task.round)],
  };
}

/** Take a job back from an agent that dropped out, and ask everyone else. */
export function reopen(task: Task, agents: Agent[], now = Date.now()): Task {
  if (task.status !== "working" && task.status !== "verified") return task;
  const open: Task = {
    ...task, status: "open", awardedTo: undefined, proof: undefined, part: undefined, place: undefined, amount: task.offer ?? task.amount,
    round: 1, counterAmount: undefined,
    history: [...task.history, says("opened", `Taken back from ${nameOf(agents, task.awardedTo ?? "")} and reopened`, 1)],
  };
  return { ...open, ...invite(open, agents, now) };
}

export function cancel(task: Task): Task {
  if (!isOpen(task)) return task;
  return {
    ...task, status: "cancelled", waiting: undefined, waitUntil: undefined,
    bids: task.bids.map((b) => ({ ...b, active: false })),
    history: [...task.history, says("cancel", `Cancelled by ${task.requester}`, task.round)],
  };
}

/** An agent lost its connection: its live bids go with it. */
export function dropAgent(task: Task, agent: Agent): Task {
  const bidding = isOpen(task) && task.bids.some((b) => b.active && b.agentId === agent.id);
  const holding = task.status === "working" && task.awardedTo === agent.id;
  if (!bidding && !holding) return task;
  return {
    ...task,
    bids: task.bids.map((b) => (b.agentId === agent.id ? { ...b, active: false } : b)),
    history: [...task.history, says("offline", `${agent.name} lost its connection${bidding ? ", bid withdrawn" : ""}`, task.round)],
  };
}

/** Put a new agent where there is most room. */
export function openMeshPoint(agents: Agent[]): { x: number; y: number } {
  const spots = Array.from({ length: 40 }, () => ({ x: 14 + Math.random() * 72, y: 24 + Math.random() * 54 }));
  const room = (p: { x: number; y: number }) => Math.min(...agents.map((a) => Math.hypot(a.x - p.x, a.y - p.y)));
  return spots.reduce((best, p) => (room(p) > room(best) ? p : best));
}

export const newAgentId = () => uid("a");

/** Read a typed Pi amount. Returns a message when it cannot be used. */
export function parsePi(text: string): { value: number } | { error: string } {
  const value = Number(text.trim().replace(",", "."));
  if (!text.trim()) return { error: "Enter an amount in Pi." };
  if (!Number.isFinite(value)) return { error: "Use numbers only, like 0.8." };
  if (value < MIN_PI) return { error: `The smallest amount is ${MIN_PI} Pi.` };
  if (value > MAX_PI) return { error: "The largest amount is 10,000 Pi." };
  return { value: +value.toFixed(2) };
}
