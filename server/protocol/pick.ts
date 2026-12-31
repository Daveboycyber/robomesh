import type { SharedAgent, SharedTask } from "../mesh/mesh.types.js";
import { bidValue } from "../mesh/reputation.js";

/** Robots get this long to name a price before one is picked. */
export const BIDDING_MS = 30_000;
const ONLINE_MS = 60_000;

export interface Candidate { agentId: string; name: string; amount: number }

/**
 * The bids that may be picked, best first, in the same order the operator sees them: price, weighed
 * against the robot's record. A bid that cannot be used is left out, so it never blocks the others.
 */
export function rank(
  task: SharedTask, agents: Map<string, SharedAgent>, scores: Map<string, number | null>, busy: Set<string>, now: number,
): Candidate[] {
  const most = task.limit ?? task.offer;
  return task.bids.flatMap((b) => {
    const agent = agents.get(b.agentId);
    // Only a robot that signs its reports can ever be paid.
    const fit = agent?.publicKey && now - agent.seen < ONLINE_MS && !busy.has(b.agentId) && !task.auto?.skip.includes(b.agentId)
      && Number.isFinite(b.amount) && b.amount > 0 && b.amount <= most && b.agentId !== task.delegatedBy;
    return fit ? [{ agentId: b.agentId, name: agent.name, amount: b.amount, value: bidValue(b.amount, scores.get(b.agentId) ?? null), at: b.at }] : [];
  }).sort((a, b) => a.value - b.value || a.at - b.at).map(({ agentId, name, amount }) => ({ agentId, name, amount }));
}
