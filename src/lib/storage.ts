/**
 * Keeps the demo and any unfinished payment across refreshes. Storage can be blocked, full or
 * hold something unreadable, so every call is safe to fail.
 */
import type { Agent, LedgerEntry, Task } from "@/types";
import type { Payment } from "./useSettlement";

const DEMO = "robomesh:demo:v1";
const PAYMENT = "robomesh:payment:v1";

export type Demo = { agents: Agent[]; tasks: Task[]; ledger: LedgerEntry[] };

function read(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* the session still works, it just will not survive a refresh */
  }
}

export function loadDemo(): Demo | null {
  const d = read(DEMO) as Demo | null;
  const ok = d && Array.isArray(d.agents) && d.agents.length > 0 && Array.isArray(d.tasks) && Array.isArray(d.ledger)
    && d.agents.every((a) => a?.id && a.name && Array.isArray(a.capabilities))
    && d.tasks.every((t) => t?.id && typeof t.amount === "number" && Array.isArray(t.bids) && Array.isArray(t.history))
    && d.ledger.every((l) => l?.id && typeof l.pi === "number" && typeof l.at === "number");
  return ok ? d : null;
}
export const saveDemo = (demo: Demo | null) => write(DEMO, demo);

/** Only a payment Pi knows about is worth recovering; anything earlier never charged anyone. */
export function loadPayment(): Payment | null {
  const p = read(PAYMENT) as Payment | null;
  return p?.paymentId && p.taskId && typeof p.amount === "number" ? p : null;
}
export const savePayment = (payment: Payment | null) => write(PAYMENT, payment);
