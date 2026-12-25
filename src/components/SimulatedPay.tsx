import { useState } from "react";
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

/** Settling with no Pi moving: approve the spend, then accept or reject the work. */
export function SimulatedPay({ task, agentName, username, onAuthorize, onClose }: Props) {
  const [asking, setAsking] = useState(false);
  const [declined, setDeclined] = useState(false);
  const s = task.settlement;

  if (s?.state === "held") {
    return (
      <div className="pay proof">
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
  if (s) {
    const refunded = s.state === "refunded";
    return (
      <div className="pay proof">
        <Simulated />
        <p>
          <strong>{refunded ? `Rejected. ${pi(s.refund)} refunded to you` : `Paid out to ${agentName}'s owner`}</strong>
          {refunded
            ? <span>Here the robot accepts the refund. A real one can refuse, and then RoboMesh decides.</span>
            : <span>{pi(s.physical + s.compute)} to the owner ({pi(s.physical)} for the robot, {pi(s.compute)} for computing), and {pi(s.fee)} RoboMesh fee{task.part?.state === "done" ? `. ${pi(task.part.amount)} of the owner's share goes to the robot it hired` : ""}</span>}
        </p>
      </div>
    );
  }
  if (!asking) {
    return (
      <>
        {declined ? <p className="blocked">You declined. Nothing was authorized.</p> : null}
        <button type="button" className="btn primary wide" onClick={() => { setAsking(true); setDeclined(false); }}>
          Pay {pi(task.amount)} (simulated)
        </button>
      </>
    );
  }
  return (
    <div className="pay proof" role="group" aria-label="Authorize the payment">
      <Simulated />
      <p><strong>Approve paying {pi(task.amount)}?</strong><span>In Pi Browser, your Pi wallet asks you this.</span></p>
      <dl className="spend">
        <div><dt>From</dt><dd>{username ? `@${username}'s Pi wallet` : "Your Pi wallet"}</dd></div>
        <div><dt>To</dt><dd>RoboMesh, held until you accept the work</dd></div>
        <div><dt>For</dt><dd>{task.title}, by {agentName}</dd></div>
        <div><dt>Your limit</dt><dd>{pi(task.counterAmount ?? task.offer ?? task.amount)} for this job</dd></div>
      </dl>
      <div className="task-actions">
        <button type="button" className="btn small primary" onClick={onAuthorize}>Approve {pi(task.amount)}</button>
        <button type="button" className="btn small plain" onClick={() => { setAsking(false); setDeclined(true); }}>Decline</button>
      </div>
    </div>
  );
}
