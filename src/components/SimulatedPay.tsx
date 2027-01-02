import { useEffect, useId, useState } from "react";
import type { Task } from "@/types";
import { Simulated } from "./PaymentPanel";

interface Props {
  task: Task;
  agentName: string;
  /** Who is signed in with Pi, if anyone */
  username?: string;
  onAuthorize: () => void;
  onClose: (accept: boolean) => void;
}

const pi = (n: number) => `${n.toFixed(2)} Pi`;

type Phase = "idle" | "wallet" | "sending" | "held" | "receipt";

/** Stable fake transaction id for a simulated settlement (not on-chain). */
function simTxId(taskId: string, amount: number): string {
  const body = `${taskId}:${amount.toFixed(2)}`;
  let h = 2166136261;
  for (let i = 0; i < body.length; i++) h = Math.imul(h ^ body.charCodeAt(i), 16777619);
  return `sim_tx_${(h >>> 0).toString(16).padStart(8, "0")}`;
}

/** Settling with no Pi moving: a wallet-style dialog, then accept or reject the work. */
export function SimulatedPay({ task, agentName, username, onAuthorize, onClose }: Props) {
  const titleId = useId();
  const s = task.settlement;
  const [phase, setPhase] = useState<Phase>(() => (s?.state === "held" ? "held" : s ? "receipt" : "idle"));
  const [declined, setDeclined] = useState(false);

  useEffect(() => {
    if (s?.state === "held") setPhase("held");
    else if (s) setPhase("receipt");
  }, [s?.state, s]);

  useEffect(() => {
    if (phase !== "sending") return;
    const t = setTimeout(() => {
      onAuthorize();
      setPhase("held");
    }, 900);
    return () => clearTimeout(t);
  }, [phase, onAuthorize]);

  if (phase === "receipt" && s) {
    const refunded = s.state === "refunded";
    const tx = simTxId(task.id, s.amount);
    return (
      <div className="pay proof sim-receipt" role="status">
        <Simulated />
        <p>
          <strong>{refunded ? `Rejected. ${pi(s.refund)} refunded to you` : `Payment complete`}</strong>
          {refunded
            ? <span>Here the robot accepts the refund. A real one can refuse, and then RoboMesh decides.</span>
            : <span>{pi(s.physical + s.compute)} to {agentName}'s owner ({pi(s.physical)} robot, {pi(s.compute)} compute), {pi(s.fee)} fee{task.part?.state === "done" ? `. ${pi(task.part.amount)} of the owner's share goes to the robot it hired` : ""}.</span>}
        </p>
        <dl className="sim-tx">
          <div><dt>Status</dt><dd>{refunded ? "Refunded" : "Settled"}</dd></div>
          <div><dt>Amount</dt><dd>{pi(s.amount)}</dd></div>
          <div><dt>Job</dt><dd>{task.title}</dd></div>
          <div><dt>To</dt><dd>{agentName}'s owner</dd></div>
          {username ? <div><dt>From</dt><dd>@{username}</dd></div> : null}
          <div><dt>Tx id</dt><dd><code>{tx}</code></dd></div>
          <div><dt>Network</dt><dd>Simulated (no Pi moved)</dd></div>
        </dl>
      </div>
    );
  }

  if (phase === "held" && s?.state === "held") {
    return (
      <div className="pay proof" role="status">
        <Simulated />
        <p>
          <strong>{pi(s.amount)} approved and held by RoboMesh</strong>
          <span>Look at the report above. Accept it to pay {agentName}'s owner, or reject it to get your Pi back.</span>
        </p>
        <div className="task-actions">
          <button type="button" className="btn small primary" onClick={() => onClose(true)}>Accept and pay</button>
          <button type="button" className="btn small plain" onClick={() => onClose(false)}>Reject the work</button>
        </div>
      </div>
    );
  }

  if (phase === "wallet" || phase === "sending") {
    return (
      <div className="sim-wallet-backdrop" role="presentation" onClick={() => phase === "wallet" && setPhase("idle")}>
        <div
          className="sim-wallet"
          role="dialog"
          aria-modal="true"
          aria-labelledby={titleId}
          onClick={(e) => e.stopPropagation()}
        >
          <Simulated />
          <h3 id={titleId}>Pi wallet</h3>
          <p className="sim-wallet-lead">
            {phase === "sending" ? "Confirming payment…" : "Review and approve this payment."}
          </p>
          <dl className="sim-tx">
            <div><dt>Amount</dt><dd><strong>{pi(task.amount)}</strong></dd></div>
            <div><dt>Job</dt><dd>{task.title}</dd></div>
            <div><dt>Pay to</dt><dd>{agentName}'s owner</dd></div>
            <div><dt>Held by</dt><dd>RoboMesh until you accept the work</dd></div>
            {username ? <div><dt>Account</dt><dd>@{username}</dd></div> : <div><dt>Account</dt><dd>Demo operator</dd></div>}
          </dl>
          {phase === "sending" ? (
            <p className="sim-wallet-wait" role="status">Sending to RoboMesh…</p>
          ) : (
            <div className="task-actions">
              <button type="button" className="btn small primary" onClick={() => setPhase("sending")}>
                Approve {pi(task.amount)}
              </button>
              <button type="button" className="btn small plain" onClick={() => { setPhase("idle"); setDeclined(true); }}>
                Decline
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <>
      {declined ? <p className="blocked">You declined. Nothing was authorized.</p> : null}
      <button type="button" className="btn primary wide" onClick={() => { setPhase("wallet"); setDeclined(false); }}>
        Pay {pi(task.amount)} (simulated)
      </button>
    </>
  );
}
