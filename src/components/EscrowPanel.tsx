import { FormEvent, useEffect, useState } from "react";
import { parsePi } from "@/lib/mesh";
import type { SharedTask } from "@/lib/sharedMesh";
import { Live } from "./PaymentPanel";

interface EscrowPanelProps {
  held: SharedTask;
  agentName: string;
  onRelease: () => void;
  onDispute: (reason: string, refund: number) => void;
}

const when = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
const pi = (n: number) => `${+n.toFixed(7)} Pi`;

/**
 * The operator's payment while RoboMesh holds it: accept the work now, or dispute it before the
 * window closes. Afterwards: who got what.
 */
export function EscrowPanel({ held, agentName, onRelease, onDispute }: EscrowPanelProps) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [refund, setRefund] = useState("");
  const [error, setError] = useState("");
  const [, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 30_000);
    return () => clearInterval(timer);
  }, []);
  if (!held.escrow) return null;
  const paid = held.escrow.amount;

  function submit(e: FormEvent) {
    e.preventDefault();
    const amount = parsePi(refund);
    if (!reason.trim()) return setError("Say what was wrong.");
    if ("error" in amount) return setError(amount.error);
    if (amount.value > paid) return setError(`You paid ${pi(paid)}. Ask for that or less.`);
    onDispute(reason.trim(), amount.value);
    setOpen(false);
  }

  if (held.status === "settled" || held.status === "refunded") {
    const s = held.split;
    return (
      <div className="pay proof escrow">
        <Live />
        <p>
          <strong>{held.status === "refunded" ? "Refunded in full" : `Paid out to ${agentName}'s owner`}</strong>
          {s && s.owner > 0 ? <span>{pi(s.owner)} to the owner, {pi(s.fee)} RoboMesh fee</span> : null}
          {s && s.owner > 0 && s.physical != null && s.compute != null ? <span>{pi(s.physical)} physical, {pi(s.compute)} compute</span> : null}
          {s && s.refund > 0 ? <span>{pi(s.refund)} back to you</span> : null}
          {held.resolution ? <small>{{ agent: `${agentName} accepted the refund`, admin: "Decided by RoboMesh", operator: "You accepted the work", timeout: "Nobody disputed it in time", failed: `${agentName} could not do the job`, unproven: `${agentName} never sent a signed report`, changed: "The job changed while it was being paid for" }[held.resolution.by]}</small> : null}
        </p>
      </div>
    );
  }

  if (held.status === "disputed" && held.dispute) {
    return (
      <div className="pay stuck escrow" role="status">
        <Live />
        <p>
          <strong>You asked for {pi(held.dispute.refund)} back</strong>
          <span>{held.dispute.reason}</span>
          <span>
            {held.dispute.answer ? `${agentName} said: “${held.dispute.answer.text}” RoboMesh will decide.`
              : `Waiting for ${agentName}. If it does not answer, you get the refund.`}
          </span>
        </p>
        <div className="task-actions">
          <button type="button" className="btn small" onClick={onRelease}>Drop the dispute and pay</button>
        </div>
      </div>
    );
  }

  // Only the agent's signed report can release money.
  const unproven = held.status === "verified" && !held.proof?.signatureVerified;
  return (
    <div className="pay proof escrow">
      <Live />
      <p>
        <strong>{pi(paid)} held by RoboMesh</strong>
        <span>
          {unproven && held.releaseAt ? `${agentName} has not sent a signed report. If it does not by ${when(held.releaseAt)}, you get your Pi back.`
            : held.releaseAt ? `It goes to ${agentName}'s owner on ${when(held.releaseAt)} unless you dispute the work.`
            : `It goes to ${agentName}'s owner once the work is reported and you accept it.`}
        </span>
      </p>
      {held.status === "verified" ? (
        <div className="task-actions">
          {unproven ? null : <button type="button" className="btn small" onClick={onRelease}>Accept and pay now</button>}
          <button type="button" className="btn small plain" aria-expanded={open} onClick={() => { setOpen(!open); setError(""); setRefund(paid.toFixed(2)); }}>
            Dispute
          </button>
        </div>
      ) : null}
      {open ? (
        <form onSubmit={submit} noValidate>
          <label className="field">
            What was wrong
            <input value={reason} maxLength={200} autoFocus onChange={(e) => { setReason(e.target.value); setError(""); }}
              placeholder="Two items were missing from the bin" />
          </label>
          <label className="field">
            Refund you ask for (Pi)
            <input value={refund} maxLength={12} inputMode="decimal" aria-invalid={!!error}
              onChange={(e) => { setRefund(e.target.value); setError(""); }} />
          </label>
          <button type="submit" className="btn primary">Send dispute</button>
          <p className="field-error" role="alert">{error}</p>
        </form>
      ) : null}
    </div>
  );
}
