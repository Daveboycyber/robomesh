import type { SharedTask } from "@/lib/sharedMesh";

interface AutoPanelProps {
  /** The job as the shared mesh has it. */
  held: SharedTask;
  robotName: string;
  /** Automatic picking can be turned on for this job right now */
  canStart: boolean;
  signedIn: boolean;
  onStart: () => void;
  onApprove: () => void;
  onDecline: () => void;
  onManual: () => void;
  onSafe: () => void;
}

const time = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

/** RoboMesh picking a robot for this job, and what the operator has to say about it. */
export function AutoPanel({ held, robotName, canStart, signedIn, onStart, onApprove, onDecline, onManual, onSafe }: AutoPanelProps) {
  const auto = held.auto;

  if (held.status === "working") {
    if (!auto?.stalled) return null;
    const late = auto.stalled.reason === "late";
    return (
      <div className="pay stuck" role="alert">
        <p>
          <strong>{late ? `${robotName} has run out of time` : `${robotName} stopped answering`}</strong>
          <span>It may still be moving, so no other robot has been sent. Go on only when you know it has stopped, or is out of the way.</span>
          {held.escrow ? <span>Your {held.escrow.amount.toFixed(2)} Pi goes back to you, and the job is posted again.</span> : null}
          <span>{late ? "You can also wait for it to finish." : "If it answers again, it carries on with the job."}</span>
        </p>
        <div className="task-actions"><button type="button" className="btn small" onClick={onSafe}>It is safe, find another robot</button></div>
      </div>
    );
  }
  if (held.status !== "open") return null;

  if (!auto || auto.stopped) {
    const why = auto?.stopped === "human" ? "Automatic picking has stopped for this job. Robots failed it, or one may still be moving, so look into it and choose the next one yourself."
      : auto ? "You did not answer in time, so the robot RoboMesh picked was let go." : null;
    if (!why && !canStart) return null;
    return (
      <div className={why ? "pay stuck" : "pay"}>
        <p>
          {why ? <strong>{why}</strong> : <strong>Want RoboMesh to choose?</strong>}
          {canStart ? <span>It picks the best offer from a connected robot, within the spending limits. You approve it before it starts.{signedIn ? "" : " You need to sign in with Pi first."}</span> : null}
        </p>
        {canStart ? <div className="task-actions"><button type="button" className="btn small" onClick={onStart}>{signedIn ? "Choose for me" : "Sign in with Pi"}</button></div> : null}
      </div>
    );
  }

  if (auto.pick) {
    const { name, amount, usd, until } = auto.pick;
    return (
      <div className="pay" role="status">
        <p>
          <strong>RoboMesh picked {name} for {amount.toFixed(2)} Pi</strong>
          <span>About ${usd.toFixed(2)}. It starts only if you approve it by {time(until)}.</span>
        </p>
        <div className="task-actions">
          <button type="button" className="btn small primary" onClick={onApprove}>Approve {name}</button>
          <button type="button" className="btn small" onClick={onDecline}>Pick another</button>
          <button type="button" className="btn small plain" onClick={onManual}>I will choose myself</button>
        </div>
      </div>
    );
  }
  return (
    <div className="pay" role="status">
      <p>
        <strong>RoboMesh is choosing a robot</strong>
        <span>{auto.waiting ? `Not yet: ${auto.waiting}. It keeps trying.` : "It gives robots half a minute to name a price. You approve its choice before the robot starts."}</span>
        {auto.redispatches ? <span>The job has been posted again {auto.redispatches === 1 ? "once" : "twice"}. After two times, you choose.</span> : null}
      </p>
      <div className="task-actions"><button type="button" className="btn small plain" onClick={onManual}>I will choose myself</button></div>
    </div>
  );
}
