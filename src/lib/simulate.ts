/**
 * Settling without moving any Pi, step by step the way a real payment goes: the operator approves,
 * RoboMesh holds the money, and the operator accepts the work or rejects it.
 */
import type { Agent, LedgerEntry, Task } from "@/types";
import { says } from "./mesh";
import { partOpen } from "./teamwork";

/** The server's defaults: a 3% fee, and 80% of the rest to the physical robot. */
const FEE = 0.03;
const PHYSICAL = 0.8;
const cents = (n: number) => +n.toFixed(2);

/** A simulated agent reports its job. Nothing is signed, and the report says so. */
export function report(task: Task, agents: Agent[]): Task {
  const agent = agents.find((a) => a.id === task.awardedTo);
  if (task.status !== "working" || !agent || partOpen(task)) return task;
  return {
    ...task, status: "verified",
    proof: { summary: `${task.title}: done, no faults found`, telemetry: "battery: 86%; sensors: ok", at: Date.now(), by: "agent", simulated: true },
    history: [...task.history, says("done", `${agent.name} sent its delivery evidence`, task.round)],
  };
}

export function authorize(task: Task): Task {
  if (task.status !== "verified" || task.settlement) return task;
  return {
    ...task, settlement: { state: "held", amount: task.amount, physical: 0, compute: 0, fee: 0, refund: 0 },
    history: [...task.history, says("pay", `${task.requester} authorized ${task.amount.toFixed(2)} Pi (simulated)`, task.round)],
  };
}

/** Accepting pays the agent's owner. Rejecting sends everything back. */
export function close(task: Task, accept: boolean): Task {
  if (task.settlement?.state !== "held") return task;
  const { amount } = task.settlement;
  if (!accept) {
    return {
      ...task, status: "refunded", settlement: { ...task.settlement, state: "refunded", refund: amount },
      history: [...task.history, says("pay", `Work rejected, ${amount.toFixed(2)} Pi refunded (simulated)`, task.round)],
    };
  }
  const fee = cents(amount * FEE), owner = cents(amount - fee), physical = cents(owner * PHYSICAL);
  return {
    ...task, status: "settled", settlement: { state: "paid", amount, fee, physical, compute: cents(owner - physical), refund: 0 },
    history: [...task.history, says("pay", `Work accepted, ${owner.toFixed(2)} Pi paid out (simulated)`, task.round)],
  };
}

/** The ledger line for a closed task. */
export function ledgerLine(task: Task, agentName: string): LedgerEntry | null {
  const s = task.settlement;
  if (!s || s.state === "held") return null;
  return {
    id: `sim-${task.id}`, taskId: task.id, at: Date.now(), pi: s.amount, simulated: true,
    text: s.state === "paid" ? `${agentName} settled “${task.title}”` : `“${task.title}” rejected and refunded`,
    splits: s.state === "paid"
      ? [
        { role: "physical", label: agentName, pi: s.physical, agentId: task.awardedTo },
        { role: "compute", label: "Compute", pi: s.compute },
        { role: "fee", label: "RoboMesh fee", pi: s.fee },
      ]
      : [{ role: "refund", label: "Back to the operator", pi: s.refund }],
  };
}
