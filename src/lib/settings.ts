import type { LedgerEntry, Task } from "@/types";

export type Theme = "light" | "dark" | "device";

/** What the operator chose. Kept in this browser, and kept to by this page: the shared mesh does not know it. */
export interface Settings {
  /** Most Pi for one job, and for all jobs given out in a day. null is no limit */
  perJob: number | null;
  perDay: number | null;
  /** No new jobs and no awards until this is off again */
  paused: boolean;
  notify: boolean;
  theme: Theme;
  /** The side bar shows only its icons */
  narrow: boolean;
}
export const DEFAULTS: Settings = { perJob: null, perDay: null, paused: false, notify: false, theme: "light", narrow: false };
/** What a new job starts with: the most to pay, and the robot that needs help */
export const NEW_JOB = { offer: 0.8, requester: "atlas" };

const KEY = "robomesh:settings:v1";
const amount = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

/** Reads anything, and keeps only what makes sense. */
export function clean(raw: unknown): Settings {
  const s = (raw && typeof raw === "object" ? raw : {}) as Partial<Settings>;
  return {
    perJob: amount(s.perJob), perDay: amount(s.perDay), paused: s.paused === true, notify: s.notify === true,
    theme: s.theme === "dark" || s.theme === "device" ? s.theme : "light",
    narrow: s.narrow === true,
  };
}
export function loadSettings(): Settings {
  try { return clean(JSON.parse(localStorage.getItem(KEY) ?? "null")); } catch { return DEFAULTS; }
}
export function saveSettings(s: Settings) {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* blocked storage: it lasts until the page closes */ }
}

export const startOfDay = (now = Date.now()) => new Date(now).setHours(0, 0, 0, 0);

/** Pi promised to robots since then: jobs given out, less the ones called off or refunded. Practice jobs count too. */
export function promised(tasks: Task[], since: number): number {
  return tasks.reduce((sum, t) => {
    if (!t.awardedTo || t.status === "cancelled" || t.status === "refunded" || t.settlement?.state === "refunded") return sum;
    const at = t.history.filter((h) => h.type === "award").at(-1)?.at ?? t.createdAt;
    return at >= since ? sum + t.amount : sum;
  }, 0);
}

const pi = (n: number) => `${+n.toFixed(7)} Pi`;
/** Why the operator's own limits stop this, if they do. */
export function overLimit(s: Settings, price: number, tasks: Task[], now = Date.now()): string | undefined {
  if (s.paused) return "New work is paused. Turn it back on in Settings.";
  if (s.perJob !== null && price > s.perJob) return `That is over your limit of ${pi(s.perJob)} for one job. You can change it in Settings.`;
  const today = promised(tasks, startOfDay(now));
  if (s.perDay !== null && today + price > s.perDay + 1e-9) return `That would take today to ${pi(today + price)}, over your limit of ${pi(s.perDay)} a day. You can change it in Settings.`;
  return undefined;
}

/** Finished payments, real and practice kept apart. */
export function spent(ledger: LedgerEntry[], since: number) {
  const mine = ledger.filter((l) => l.at >= since);
  const sum = (list: LedgerEntry[]) => list.reduce((n, l) => n + l.pi, 0);
  return { real: sum(mine.filter((l) => !l.simulated)), practice: sum(mine.filter((l) => l.simulated)), count: mine.length };
}
