import { isOpen } from "@/lib/mesh";
import type { Task } from "@/types";

export const STEPS = ["Choose", "Work", "Check", "Pay"];
export const stepOf = (t: Task) => (isOpen(t) ? 0 : t.status === "verified" ? (t.settlement ? 3 : 2) : t.status === "settled" || t.status === "refunded" ? 4 : 1);

/** How far a job is, small enough for a list. */
export function Progress({ task }: { task: Task }) {
  const at = stepOf(task);
  if (task.status === "cancelled") return null;
  return (
    <span className="progress" role="img" aria-label={at > 3 ? "Finished" : `Step ${at + 1} of 4: ${STEPS[at]}`}>
      {STEPS.map((s, i) => <i key={s} className={i < at ? "past" : i === at ? "now" : ""} />)}
    </span>
  );
}
