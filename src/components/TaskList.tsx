import { FormEvent, useState } from "react";
import { isLive, isOpen, MAX_ROUNDS, parsePi } from "@/lib/mesh";
import type { Payment } from "@/lib/useSettlement";
import type { Agent, Task } from "@/types";
import type { SharedTask } from "@/lib/sharedMesh";
import { EscrowPanel } from "./EscrowPanel";
import { PaymentFailure, PaymentPanel } from "./PaymentPanel";
import { SimulatedPay } from "./SimulatedPay";
import { Kind } from "./Badges";
import { MachineIcon } from "@/brand/Machines";

interface TaskListProps {
  sharedTasks?: { id: string; title: string; status: string; parentId?: string | null; delegatedBy?: string | null; award?: { name: string } | null }[];
  tasks: Task[];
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

const STEPS = ["Quote", "Work", "Evidence", "Settle"];
const stepOf = (t: Task) => (isOpen(t) ? 0 : t.status === "verified" ? 2 : t.status === "settled" || t.status === "refunded" ? 4 : 1);

export function TaskList({
  tasks,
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
    return <p className="empty">No tasks yet. Post one and agents will bid on it.</p>;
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

        return (
          <li key={t.id}>
            <div className="task-head">
              <h3>{t.title}</h3>
              <span className={`state ${t.status}`}>{t.status === "verified" ? "Work done" : t.status}</span>
            </div>
            {t.status !== "cancelled" ? (
              <ol className="steps" aria-label="Progress">
                {STEPS.map((step, i) => {
                  const at = stepOf(t);
                  return <li key={step} className={i < at ? "past" : ""} aria-current={i === at ? "step" : undefined}>{step}</li>;
                })}
              </ol>
            ) : null}
            <p className="hint">
              {t.awardedTo
                ? `${agentName(t.awardedTo)} has the job at ${t.amount.toFixed(2)} Pi`
                : `${t.requester} offers up to ${t.amount.toFixed(2)} Pi`}
              {isOpen(t) ? `, round ${t.round}` : ""}
              {isOpen(t) && t.counterAmount != null
                ? `, countered at ${t.counterAmount.toFixed(2)} Pi`
                : ""}
            </p>
            <dl className="spend">
              <div><dt>Who authorizes</dt><dd>You, in your Pi wallet</dd></div>
              <div><dt>Limit</dt><dd>{(t.counterAmount ?? t.offer ?? t.amount).toFixed(2)} Pi per task</dd></div>
              <div><dt>Rejected job</dt><dd>{t.awardedTo ? "Dispute it and ask for a refund. If the agent refuses, RoboMesh decides." : "Cancel it, or award a different bid."}</dd></div>
            </dl>

            {t.awardedTo && quotes.length > 1 ? (
              <p className="hint">Quotes: {quotes.map((b) => `${agentName(b.agentId)}${makerOf(b.agentId)} ${b.amount.toFixed(2)} Pi`).join(", ")}</p>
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
                      <strong>{t.bids.length ? "No bids are left on this task" : "No agent answered in time"}</strong>
                      <span>{t.history.slice(-3).filter((h) => ["silent", "offline", "revise"].includes(h.type)).map((h) => h.message).join(". ")}</span>
                    </p>
                  </div>
                ) : null}
                {activeBids.length > 0 && (() => {
                  const makers = [...new Set(activeBids.map((b) => agents.find((a) => a.id === b.agentId)?.maker).filter(Boolean))];
                  return makers.length > 1 ? <p className="hint">Bids from {makers.length} manufacturers: {makers.join(", ")}</p> : null;
                })()}
                {activeBids.length > 0 && (
                  <ul className="bids">
                    {activeBids.map((bid) => {
                      const agent = agents.find((a) => a.id === bid.agentId);
                      return (
                        <li key={`${bid.agentId}-${bid.round}`}>
                          {agent ? <MachineIcon agent={agent} size={46} /> : null}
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
                          <button type="button" className="btn small" onClick={() => onAward(t.id, bid.agentId)}>Award</button>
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
                    Request better terms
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
                    Counter-offer
                  </button>
                  </>
                  )}
                  <button type="button" className="btn small plain" onClick={() => onCancel(t.id)}>
                    Cancel task
                  </button>
                </div>

                {lastRound && activeBids.length > 0 ? <p className="hint">That was the last round. Award a bid or cancel the task.</p> : null}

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
                    <button type="submit" className="btn primary">Send counter-offer</button>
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
                      <button type="button" className="btn wide primary" onClick={() => onSimulate(t.id, "report")}>Get {worker.name}'s report</button>
                    ) : null}
                    <button type="button" className={`btn wide${worker?.endpoint ? " primary" : ""}`} onClick={() => {
                      onDone(t.id, note?.id === t.id ? note.text : "");
                      setNote(null);
                    }}>
                      Confirm work is done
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
                  <strong>{t.proof.by === "agent" ? `Delivery evidence from ${agentName(t.awardedTo ?? "")}` : "Confirmed by you, not a signed agent report"}</strong>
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
                  {failures[t.id] ? "Try again" : `Settle ${t.amount.toFixed(2)} Pi`}
                </button>
                {payment ? <p className="hint">Finish the other payment first.</p> : null}
                <button type="button" className="link" onClick={() => onReopen(t.id)}>Not done right? Ask other agents</button>
              </>
            ) : null}

            {t.shared && held[t.shared.id]?.escrow ? (
              <EscrowPanel held={held[t.shared.id]} agentName={agentName(t.awardedTo ?? "")}
                onRelease={() => onRelease(t.id)} onDispute={(reason, refund) => onDispute(t.id, reason, refund)} />
            ) : null}

            {t.history?.length > 0 && (
              <>
                <button
                  type="button"
                  className="link"
                  aria-expanded={!!showHistory}
                  onClick={() => setExpandedHistory((prev) => ({ ...prev, [t.id]: !prev[t.id] }))}
                >
                  {showHistory ? "Hide" : "Show"} negotiation log ({t.history.length})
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
          </li>
        );
      })}
    </ul>
  );
}
