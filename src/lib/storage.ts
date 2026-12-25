/**
 * Keeps the demo and any unfinished payment across refreshes. Storage can be blocked, full or
 * hold something unreadable, so every call is safe to fail.
 */
import { seedAgents } from "../data/seed";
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

/** Demos saved while Harbor was a port crane get the example robots as they are now, and the ones added since. */
function refresh(agents: Agent[]): Agent[] {
  if (!agents.some((a) => a.id === "harbor" && a.role === "Port crane")) return agents;
  const now = agents.map((a) => {
    const seed = seedAgents.find((s) => s.id === a.id);
    return seed ? { ...a, role: seed.role, capabilities: seed.capabilities } : a;
  });
  return [...now, ...seedAgents.filter((s) => ["sable", "juno", "reef"].includes(s.id) && !agents.some((a) => a.id === s.id))];
}

export function loadDemo(): Demo | null {
  const d = read(DEMO) as Demo | null;
  const ok = d && Array.isArray(d.agents) && d.agents.length > 0 && Array.isArray(d.tasks) && Array.isArray(d.ledger)
    && d.agents.every((a) => a?.id && a.name && Array.isArray(a.capabilities))
    && d.tasks.every((t) => t?.id && typeof t.amount === "number" && Array.isArray(t.bids) && Array.isArray(t.history))
    && d.ledger.every((l) => l?.id && typeof l.pi === "number" && typeof l.at === "number");
  if (!ok) return null;
  // Saved before simulated entries were marked: without a transaction, only the shared mesh's are real.
  return { ...d, agents: refresh(d.agents), ledger: d.ledger.map((l) => (l.txid || l.simulated || l.id.startsWith("le_") ? l : { ...l, simulated: true })) };
}
export const saveDemo = (demo: Demo | null) => write(DEMO, demo);

/** Only a payment Pi knows about is worth recovering; anything earlier never charged anyone. */
export function loadPayment(): Payment | null {
  const p = read(PAYMENT) as Payment | null;
  return p?.paymentId && p.taskId && typeof p.amount === "number" ? p : null;
}
export const savePayment = (payment: Payment | null) => write(PAYMENT, payment);
