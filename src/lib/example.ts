import { seedAgents } from "../data/seed";
import type { Agent, Task } from "@/types";
import { says } from "./mesh";

const QUOTES = [
  { agentId: "forge", amount: 1.56, eta: "4 min" },
  { agentId: "harbor", amount: 1.72, eta: "6 min" },
  { agentId: "nimbus", amount: 1.8, eta: "8 min" },
];

/** One task with quotes from three manufacturers, ready for the operator to award and follow through. */
export function guidedExample(now = Date.now()): Task {
  const nameOf = (id: string) => seedAgents.find((a) => a.id === id)!;
  return {
    id: "example", title: "Inspect dock 4", requester: "Atlas-7", requesterId: "atlas",
    amount: 2, offer: 2, status: "open", round: 1, createdAt: now,
    bids: QUOTES.map((q) => ({ ...q, round: 1, active: true })),
    history: [
      says("opened", "Task opened at 2.00 Pi", 1),
      ...QUOTES.map((q) => says("bid", `${nameOf(q.agentId).name} (${nameOf(q.agentId).maker}) quoted ${q.amount.toFixed(2)} Pi, ${q.eta}`, 1)),
    ],
  };
}

/** The example needs its three bidders, even if they were removed or taken offline. */
export function withBidders(agents: Agent[]): Agent[] {
  const ids = QUOTES.map((q) => q.agentId);
  return [
    ...agents.map((a) => (ids.includes(a.id) && a.status === "offline" ? { ...a, status: "idle" as const } : a)),
    ...seedAgents.filter((s) => ids.includes(s.id) && !agents.some((a) => a.id === s.id)),
  ];
}
