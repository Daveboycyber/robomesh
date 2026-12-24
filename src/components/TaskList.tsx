import { FormEvent, useState } from "react";
import { isLive, isOpen, MAX_ROUNDS, parsePi } from "@/lib/mesh";
import type { Payment } from "@/lib/useSettlement";
import type { Agent, Task } from "@/types";
import type { SharedTask } from "@/lib/sharedMesh";
import { EscrowPanel } from "./EscrowPanel";
import { PaymentFailure, PaymentPanel } from "./PaymentPanel";
import { SimulatedPay } from "./SimulatedPay";
import { Kind } from "./Badges";
import { guide } from "@/lib/guide";
import { RobotPic } from "./RobotPic";

interface TaskListProps {
  sharedTasks?: { id: string; title: string; status: string; parentId?: string | null; delegatedBy?: string | null; award?: { name: string } | null }[];
  tasks: Task[];
  /** The one job shown in full */
  openId: string | null;
  onOpen: (id: string | null) => void;
  agents: Agent[];
  payment: Payment | null;
  failures: Record<string, { text: string; browser?: boolean }>;
  /** Why this task cannot be paid for right now, if so */
  payBlocked: (task: Task) => string | undefined;
  /** Whether settling this task only simulates a payment */
  simulates: (task: Task) => boolean;
  onSimulate: (taskId: string, step: "report" | "authorize" | "accept" | "reject") => void;
  username?: string;
  onAward: (taskId: string, agentId: string) => void;
  onSettle: (taskId: string) => void;
  onRequestBetter: (taskId: string) => void;
  onCounter: (taskId: string, maxAmount: number) => void;
  onCancel: (taskId: string) => void;
  onAskAgain: (taskId: string) => void;
  onReopen: (taskId: string) => void;
  onDone: (taskId: string, note: string) => void;
  onCheckPayment: () => void;
  onStopPayment: () => void;
  /** The shared mesh's view of each task, by its id there: held money and disputes */
  held: Record<string, SharedTask>;
  onRelease: (taskId: string) => void;
  onDispute: (taskId: string, reason: string, refund: number) => void;
}

const STEPS = ["Choose", "Work", "Check", "Pay"];
const stepOf = (t: Task) => (isOpen(t) ? 0 : t.status === "verified" ? (t.settlement ? 3 : 2) : t.status === "settled" || t.status === "refunded" ? 4 : 1);

export function TaskList({
  tasks,
  openId,
  onOpen,
  agents,
  sharedTasks = [],
  payment,
  failures,
  payBlocked,
  simulates,
  onSimulate,
  username,
  onAward,
  onSettle,
  onRequestBetter,
  onCounter,
  onCancel,
  onAskAgain,
  onReopen,
  onDone,
  onCheckPayment,
  onStopPayment,
  held,
  onRelease,
  onDispute,
}: TaskListProps) {
  const [counterFor, setCounterFor] = useState<string | null>(null);
  const [counterValue, setCounterValue] = useState("");
  const [counterError, setCounterError] = useState("");
  const [note, setNote] = useState<{ id: string; text: string } | null>(null);
  const [expandedHistory, setExpandedHistory] = useState<Record<string, boolean>>({});

  if (tasks.length === 0) {
    return <p className="empty">No jobs yet. Post one, or follow the practice job to see how it works.</p>;
  }

  const agentName = (id: string) => agents.find((a) => a.id === id)?.name ?? id;

  const makerOf = (id: string) => {
    const maker = agents.find((a) => a.id === id)?.maker;
    return maker ? ` (${maker})` : "";
  };

  function submitCounter(e: FormEvent, task: Task) {
    e.preventDefault();
    const limit = parsePi(counterValue);
    if ("error" in limit) return setCounterError(limit.error);
    const highest = Math.max(...task.bids.filter((b) => b.active).map((b) => b.amount));
    if (limit.value >= highest) return setCounterError(`Every bid is already ${highest.toFixed(2)} Pi or less. Go lower.`);
    onCounter(task.id, limit.value);
    setCounterFor(null);
  }

  return (
    <ul className="tasks">
      {tasks.map((t) => {
        const activeBids = t.bids.filter((b) => b.active);
        const lowest = Math.min(...activeBids.map((b) => b.amount));
        const ceiling = Math.max(t.amount, ...activeBids.map((b) => b.amount));
        const waiting = t.waiting ?? [];
        const worker = t.awardedTo ? agents.find((a) => a.id === t.awardedTo) : undefined;
        const subs = t.shared ? sharedTasks.filter((s) => s.parentId === t.shared!.id) : [];
        const gone = t.status === "working" && (!worker || worker.status === "offline");
        const paying = payment?.taskId === t.id ? payment : null;
        const realMoney = paying || (t.shared && held[t.shared.id]?.escrow);
        const simulated = !realMoney && (!!t.settlement || simulates(t));
        const blocked = payBlocked(t);
        // Each agent's last price, kept in view after the award
        const quotes = [...new Map(t.bids.map((b) => [b.agentId, b])).values()];
        const lastRound = t.round >= MAX_ROUNDS;
        const showHistory = expandedHistory[t.id];
        const next = guide(t, agents, t.shared ? held[t.shared.id] : undefined);
        const open = t.id === openId;

        return (
          <li key={t.id} className={`job${open ? " open" : ""}${next.yours ? " yours" : ""}`}>
            <h3>
              <button type="button" aria-expanded={open} onClick={() => onOpen(open ? null : t.id)}>
                <i aria-hidden="true" />
                <span>{t.title}<small>{next.text}</small></span>
                <strong>{t.amount.toFixed(2)} Pi</strong>
              </button>
            </h3>
            {open ? <div className="job-body">
            {t.status !== "cancelled" ? (
              <ol className="steps" aria-label="Progress">
                {STEPS.map((step, i) => {
                  const at = stepOf(t);
                  return <li key={step} className={i < at ? "past" : ""} aria-current={i === at ? "step" : undefined}>{step}</li>;
                })}
              </ol>
            ) : null}
            <p className="next" role="status">{next.yours ? <strong>Your turn</strong> : null}{next.text}</p>
            <p className="hint">
              {t.awardedTo
                ? `${agentName(t.awardedTo)} has the job at ${t.amount.toFixed(2)} Pi`
                : `For ${t.requester}. Pays up to ${t.amount.toFixed(2)} Pi`}
              {isOpen(t) ? `, round ${t.round}` : ""}
              {isOpen(t) && t.counterAmount != null
                ? `, your price ${t.counterAmount.toFixed(2)} Pi`
                : ""}
            </p>

                        {t.awardedTo && quotes.length > 1 ? (
              <p className="hint">Prices named: {quotes.map((b) => `${agentName(b.agentId)}${makerOf(b.agentId)} ${b.amount.toFixed(2)} Pi`).join(", ")}</p>
            ) : null}

            {isOpen(t) && (
              <>
                {waiting.length > 0 ? (
                  <p className="asking" role="status">
                    Waiting for {waiting.map((w) => agentName(w.agentId)).join(", ")}…
                  </p>
                ) : null}
                {activeBids.length === 0 && !waiting.length ? (
                  <div className="pay stuck">
                    <p>
                      <strong>{t.bids.length ? "No offers are left on this job" : "No agent answered in time"}</strong>
                      <span>{t.history.slice(-3).filter((h) => ["silent", "offline", "revise"].includes(h.type)).map((h) => h.message).join(". ")}</span>
                    </p>
                  </div>
                ) : null}
                {activeBids.length > 0 && (() => {
                  const makers = [...new Set(activeBids.map((b) => agents.find((a) => a.id === b.agentId)?.maker).filter(Boolean))];
                  return makers.length > 1 ? <p className="hint">Prices from {makers.length} different makers: {makers.join(", ")}</p> : null;
                })()}
                {activeBids.length > 0 && (
                  <ul className="bids">
                    {activeBids.map((bid) => {
                      const agent = agents.find((a) => a.id === bid.agentId);
                      return (
                        <li key={`${bid.agentId}-${bid.round}`}>
                          {agent ? <RobotPic agent={agent} size={58} /> : null}
                          <div className="bid-main">
                            <div className="bid-line">
                              <strong>
                                {agentName(bid.agentId)}
                                {agent?.record?.score != null ? <span className="score">{agent.record.score}/100</span> : null}
                              </strong>
                              <span>{bid.amount.toFixed(2)} Pi, {bid.eta}</span>
                            </div>
                            {agent ? <span className="bid-maker">{agent.maker} · {agent.role} <Kind agent={agent} /></span> : null}
                            <div className={`bar${bid.amount === lowest ? " best" : ""}`}>
                              <i style={{ width: `${(bid.amount / ceiling) * 100}%` }} />
                            </div>
                          </div>
                          <button type="button" className="btn small" aria-label={`Choose ${agentName(bid.agentId)} for ${bid.amount.toFixed(2)} Pi`} onClick={() => onAward(t.id, bid.agentId)}>Choose</button>
                        </li>
                      );
                    })}
                  </ul>
                )}

                <div className="task-actions">
                  {activeBids.length === 0 ? (
                    <button type="button" className="btn small" disabled={waiting.length > 0} onClick={() => onAskAgain(t.id)}>
                      Ask again
                    </button>
                  ) : (
                  <>
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => onRequestBetter(t.id)}
                    disabled={lastRound || waiting.length > 0}
                  >
                    Ask for lower prices
                  </button>
                  <button
                    type="button"
                    className="btn small"
                    aria-expanded={counterFor === t.id}
                    disabled={lastRound || waiting.length > 0}
                    onClick={() => {
                      setCounterError("");
                      setCounterFor(counterFor === t.id ? null : t.id);
                      setCounterValue(
                        t.counterAmount?.toFixed(2) ??
                          (activeBids.length ? lowest.toFixed(2) : t.amount.toFixed(2))
                      );
                    }}
                  >
                    Name my price
                  </button>
                  </>
                  )}
                  <button type="button" className="btn small plain" onClick={() => onCancel(t.id)}>
                    Cancel job
                  </button>
                </div>

                {lastRound && activeBids.length > 0 ? <p className="hint">That was the last round. Choose a robot or cancel the job.</p> : null}

                {counterFor === t.id && !lastRound && activeBids.length > 0 && (
                  <form onSubmit={(e) => submitCounter(e, t)} noValidate className="counter">
                    <label className="field">
                      Most you will pay (Pi)
                      <input
                        value={counterValue}
                        onChange={(e) => { setCounterValue(e.target.value); setCounterError(""); }}
                        maxLength={12}
                        aria-invalid={!!counterError}
                        inputMode="decimal"
                      />
                    </label>
                    <button type="submit" className="btn primary">Send my price</button>
                    <p className="field-error" role="alert">{counterError}</p>
                  </form>
                )}
              </>
            )}

            {t.status === "verified" && paying ? (
              <PaymentPanel payment={paying} onCheck={onCheckPayment} onStop={onStopPayment} />
            ) : null}
            {t.status === "working" ? (
              <>
                {gone ? (
                  <>
                    <div className="pay stuck" role="alert">
                      <p>
                        <strong>{worker?.name ?? "This agent"} lost its connection</strong>
                        <span>Nothing has been paid. Wait for it to come back, or give the job to another agent.</span>
                      </p>
                    </div>
                    <button type="button" className="btn wide" onClick={() => onReopen(t.id)}>Ask other agents</button>
                  </>
                ) : (
                  <>
                    <p className="hint">
                      {worker && !isLive(worker) ? `${worker.name} is simulated. Ask for its report, or confirm the work yourself.`
                        : worker?.shared ? `${worker.name} will report here when it is done. You can also confirm it yourself.`
                        : "Confirm the work is done, then settle."}
                    </p>
                    {note?.id === t.id ? (
                      <label className="field">
                        What was done
                        <input value={note.text} maxLength={160} autoFocus onChange={(e) => setNote({ id: t.id, text: e.target.value })}
                          placeholder="Crate is at dock 2, seal intact" />
                      </label>
                    ) : null}
                    {worker && !isLive(worker) ? (
                      <button type="button" className="btn wide primary" onClick={() => onSimulate(t.id, "report")}>Ask {worker.name} for its report</button>
                    ) : null}
                    <button type="button" className={`btn wide${worker?.endpoint ? " primary" : ""}`} onClick={() => {
                      onDone(t.id, note?.id === t.id ? note.text : "");
                      setNote(null);
                    }}>
                      I checked it myself, it is done
                    </button>
                    {note?.id === t.id ? null : (
                      <button type="button" className="link" onClick={() => setNote({ id: t.id, text: "" })}>Add a note</button>
                    )}
                  </>
                )}
              </>
            ) : null}

            {t.proof ? (
              <div className="pay proof">
                {t.proof.simulated ? <span className="sim-flag">Simulated report. Not signed by a real agent.</span> : null}
                <p>
                  <strong>{t.proof.by === "agent" ? `Report from ${agentName(t.awardedTo ?? "")}, as evidence of delivery` : "Confirmed by you, not a signed agent report"}</strong>
                  <span>{t.proof.summary}</span>
                  {t.proof.telemetry ? <span>{t.proof.telemetry}</span> : null}
                  {t.proof.digest ? <small title={t.proof.digest}>Report fingerprint {t.proof.digest.slice(0, 12)}</small> : null}
                </p>
              </div>
            ) : null}
            {simulated && (t.status === "verified" || t.settlement) ? (
              <>
                <SimulatedPay task={t} agentName={agentName(t.awardedTo ?? "")} username={username}
                  onAuthorize={() => onSimulate(t.id, "authorize")} onClose={(ok) => onSimulate(t.id, ok ? "accept" : "reject")} />
                {t.settlement ? null : <button type="button" className="link" onClick={() => onReopen(t.id)}>Not done right? Ask other agents</button>}
              </>
            ) : null}
            {t.status === "verified" && !paying && !simulated ? (
              <>
                {failures[t.id] ? <PaymentFailure {...failures[t.id]} /> : null}
                {blocked ? <p className="blocked">{blocked}</p> : null}
                <button type="button" className="btn primary wide" disabled={!!payment || !!blocked} onClick={() => onSettle(t.id)}>
                  {failures[t.id] ? "Try again" : `Pay ${t.amount.toFixed(2)} Pi`}
                </button>
                {payment ? <p className="hint">Finish the other payment first.</p> : null}
                <button type="button" className="link" onClick={() => onReopen(t.id)}>Not done right? Ask other agents</button>
              </>
            ) : null}

            {t.shared && held[t.shared.id]?.escrow ? (
              <EscrowPanel held={held[t.shared.id]} agentName={agentName(t.awardedTo ?? "")}
                onRelease={() => onRelease(t.id)} onDispute={(reason, refund) => onDispute(t.id, reason, refund)} />
            ) : null}

            <dl className="spend rules-of">
              <div><dt>Who approves payment</dt><dd>You, in your Pi wallet</dd></div>
              <div><dt>Your limit</dt><dd>{(t.counterAmount ?? t.offer ?? t.amount).toFixed(2)} Pi for this job</dd></div>
              <div><dt>If the work is bad</dt><dd>{t.awardedTo ? "Dispute it and ask for a refund. If the robot refuses, RoboMesh decides." : "Nothing is paid until you choose a robot and approve it."}</dd></div>
            </dl>

            {t.history?.length > 0 && (
              <>
                <button
                  type="button"
                  className="link"
                  aria-expanded={!!showHistory}
                  onClick={() => setExpandedHistory((prev) => ({ ...prev, [t.id]: !prev[t.id] }))}
                >
                  {showHistory ? "Hide" : "Show"} everything that happened ({t.history.length})
                </button>
                {showHistory && (
                  <ol className="log">
                    {[...t.history].reverse().map((ev) => (
                      <li key={ev.id}>
                        <span>Round {ev.round}</span>
                        {ev.message}
                      </li>
                    ))}
                  </ol>
                )}
              </>
            )}
            {subs.length ? (
              <ul className="subtasks">
                {subs.map((s) => (
                  <li key={s.id}>
                    <span className="hint">Subtask</span> {s.title}
                    <span className={`state ${s.status}`}>{s.status}</span>
                    {s.award?.name ? <span className="hint"> {s.award.name}</span> : null}
                  </li>
                ))}
              </ul>
            ) : null}
            </div> : null}
          </li>
        );
      })}
    </ul>
  );
}
