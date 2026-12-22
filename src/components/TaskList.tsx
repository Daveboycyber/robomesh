import { FormEvent, useMemo, useState } from "react";
import type { Agent, Task } from "@/types";

interface TaskListProps {
  tasks: Task[];
  agents: Agent[];
  settlingId?: string | null;
  verifyingId?: string | null;
  onAward: (taskId: string, agentId: string) => void;
  onVerify: (taskId: string, summary: string, telemetry?: string) => void;
  onSettle: (taskId: string) => void;
  onRequestBetter: (taskId: string) => void;
  onCounter: (taskId: string, maxAmount: number) => void;
  onCancel: (taskId: string) => void;
}

type FilterTab = "all" | "active" | "verified" | "settled";

function shortDigest(digest: string): string {
  return digest.length > 14 ? `${digest.slice(0, 8)}…${digest.slice(-6)}` : digest;
}

function stageIndex(status: Task["status"]): number {
  if (status === "open" || status === "negotiating") return 0;
  if (status === "awarded" || status === "working") return 1;
  if (status === "verified") return 2;
  if (status === "settled") return 3;
  return -1;
}

const PIPELINE_STEPS = ["1. Bid", "2. Work", "3. Verify", "4. Settle π"];

export function TaskList({
  tasks,
  agents,
  settlingId,
  verifyingId,
  onAward,
  onVerify,
  onSettle,
  onRequestBetter,
  onCounter,
  onCancel,
}: TaskListProps) {
  const [filter, setFilter] = useState<FilterTab>("all");
  const [counterFor, setCounterFor] = useState<string | null>(null);
  const [counterValue, setCounterValue] = useState("");
  const [verifyFor, setVerifyFor] = useState<string | null>(null);
  const [proofSummary, setProofSummary] = useState("");
  const [proofTelemetry, setProofTelemetry] = useState("");
  const [expandedHistory, setExpandedHistory] = useState<Record<string, boolean>>({});

  const counts = useMemo(
    () => ({
      all: tasks.length,
      active: tasks.filter(
        (t) =>
          t.status === "open" ||
          t.status === "negotiating" ||
          t.status === "working" ||
          t.status === "awarded"
      ).length,
      verified: tasks.filter((t) => t.status === "verified").length,
      settled: tasks.filter((t) => t.status === "settled").length,
    }),
    [tasks]
  );

  const visibleTasks = useMemo(() => {
    if (filter === "all") return tasks;
    if (filter === "active") {
      return tasks.filter(
        (t) =>
          t.status === "open" ||
          t.status === "negotiating" ||
          t.status === "working" ||
          t.status === "awarded"
      );
    }
    if (filter === "verified") return tasks.filter((t) => t.status === "verified");
    return tasks.filter((t) => t.status === "settled");
  }, [tasks, filter]);

  if (tasks.length === 0) {
    return <p className="empty">No tasks yet. Broadcast one to the mesh.</p>;
  }

  const agentName = (id: string) => agents.find((a) => a.id === id)?.name ?? id;

  function submitCounter(e: FormEvent, taskId: string) {
    e.preventDefault();
    const n = Number(counterValue);
    if (!(n > 0)) return;
    onCounter(taskId, n);
    setCounterFor(null);
    setCounterValue("");
  }

  function submitVerify(e: FormEvent, task: Task) {
    e.preventDefault();
    const worker = task.awardedTo ? agentName(task.awardedTo) : "Agent";
    const summary = proofSummary.trim() || `${worker} completed "${task.title}"`;
    onVerify(task.id, summary, proofTelemetry.trim() || undefined);
    setVerifyFor(null);
    setProofSummary("");
    setProofTelemetry("");
  }

  const negotiable = (status: Task["status"]) =>
    status === "open" || status === "negotiating";

  return (
    <div className="stack">
      <div className="tab-group" role="tablist" aria-label="Task filter">
        {(
          [
            ["all", `All (${counts.all})`],
            ["active", `Active (${counts.active})`],
            ["verified", `Verified (${counts.verified})`],
            ["settled", `Settled (${counts.settled})`],
          ] as Array<[FilterTab, string]>
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={filter === key}
            className={`tab-btn${filter === key ? " on" : ""}`}
            onClick={() => setFilter(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {visibleTasks.length === 0 ? (
        <p className="empty">No tasks in this view.</p>
      ) : (
        visibleTasks.map((t) => {
          const activeBids = t.bids.filter((b) => b.active);
          const lowestBid = activeBids.length
            ? Math.min(...activeBids.map((b) => b.amount))
            : null;
          const showHistory = expandedHistory[t.id];
          const workerName = t.awardedTo ? agentName(t.awardedTo) : null;
          const stage = stageIndex(t.status);

          return (
            <div className="card" key={t.id}>
              <div className="row" style={{ alignItems: "flex-start" }}>
                <div>
                  <p className="card-title">{t.title}</p>
                  <p className="mono" style={{ margin: "4px 0 0" }}>
                    {t.requester} · {t.amount.toFixed(2)} π
                    {t.counterAmount != null
                      ? ` · cap ≤ ${t.counterAmount.toFixed(2)} π`
                      : ""}
                    {workerName ? ` · worker ${workerName}` : ""}
                    {` · r${t.round}`}
                  </p>
                </div>
                <span className={`status-pill ${t.status}`}>{t.status}</span>
              </div>

              {stage >= 0 && (
                <div className="pipeline" aria-label="Task lifecycle">
                  {PIPELINE_STEPS.map((label, idx) => {
                    const cls =
                      idx < stage || t.status === "settled"
                        ? "done"
                        : idx === stage
                          ? "active"
                          : "";
                    return (
                      <div key={label} className={`pipe-step ${cls}`}>
                        {label}
                      </div>
                    );
                  })}
                </div>
              )}

              {negotiable(t.status) && (
                <div style={{ marginTop: 10 }}>
                  {activeBids.length === 0 ? (
                    <p className="empty" style={{ padding: "4px 0" }}>
                      Waiting for bids…
                    </p>
                  ) : (
                    activeBids.map((bid) => {
                      const isBest = lowestBid !== null && bid.amount === lowestBid && activeBids.length > 1;
                      return (
                        <div
                          className={`bid-row${isBest ? " best" : ""}`}
                          key={`${bid.agentId}-${bid.round}`}
                        >
                          <span className="mono">
                            <strong style={{ color: "var(--fg)", fontFamily: "var(--font)" }}>
                              {agentName(bid.agentId)}
                            </strong>
                            {" · "}
                            {bid.amount.toFixed(2)} π · {bid.eta}
                            {bid.note ? ` · ${bid.note}` : ""}
                            {bid.signatureVerified ? " · sig ✓" : ""}
                            {isBest ? " · best" : ""}
                          </span>
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => onAward(t.id, bid.agentId)}
                          >
                            Award
                          </button>
                        </div>
                      );
                    })
                  )}

                  <div className="actions-group">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => onRequestBetter(t.id)}
                      disabled={t.round >= 5}
                    >
                      Request better terms
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => {
                        setCounterFor(counterFor === t.id ? null : t.id);
                        setCounterValue(
                          t.counterAmount?.toFixed(2) ??
                            (lowestBid !== null ? lowestBid.toFixed(2) : t.amount.toFixed(2))
                        );
                      }}
                    >
                      Counter-offer
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => onCancel(t.id)}
                    >
                      Cancel
                    </button>
                  </div>

                  {counterFor === t.id && (
                    <form
                      onSubmit={(e) => submitCounter(e, t.id)}
                      className="row"
                      style={{ marginTop: 10, gap: 8 }}
                    >
                      <label className="field" style={{ margin: 0, flex: 1 }}>
                        Max you will pay (π)
                        <input
                          value={counterValue}
                          onChange={(e) => setCounterValue(e.target.value)}
                          inputMode="decimal"
                        />
                      </label>
                      <button
                        type="submit"
                        className="btn btn-primary btn-sm"
                        style={{ width: "auto", alignSelf: "end" }}
                      >
                        Send counter
                      </button>
                    </form>
                  )}
                </div>
              )}

              {(t.status === "working" || t.status === "awarded") && (
                <div className="actions-group">
                  <button
                    type="button"
                    className="btn btn-verify btn-sm"
                    disabled={verifyingId === t.id}
                    onClick={() =>
                      onVerify(
                        t.id,
                        `${workerName ?? "Agent"} completed "${t.title}"`,
                        "telemetry: ok"
                      )
                    }
                  >
                    {verifyingId === t.id ? "Verifying…" : "Verify execution"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => {
                      setVerifyFor(verifyFor === t.id ? null : t.id);
                      setProofSummary(`${workerName ?? "Agent"} completed "${t.title}"`);
                      setProofTelemetry("");
                    }}
                  >
                    Attach proof note
                  </button>
                </div>
              )}

              {verifyFor === t.id && (t.status === "working" || t.status === "awarded") && (
                <form onSubmit={(e) => submitVerify(e, t)} style={{ marginTop: 8 }}>
                  <label className="field">
                    Completion summary
                    <input
                      value={proofSummary}
                      onChange={(e) => setProofSummary(e.target.value)}
                      placeholder="Describe verified work output"
                      required
                    />
                  </label>
                  <label className="field">
                    Telemetry / output hash (optional)
                    <input
                      value={proofTelemetry}
                      onChange={(e) => setProofTelemetry(e.target.value)}
                      placeholder="e.g. battery 82%, bay 3 dock sensor ok"
                    />
                  </label>
                  <button
                    type="submit"
                    className="btn btn-verify btn-sm"
                    style={{ marginTop: 10 }}
                    disabled={verifyingId === t.id}
                  >
                    Submit proof
                  </button>
                </form>
              )}

              {t.executionProof && (
                <div className="proof-box">
                  <div className="row">
                    <span>{t.executionProof.summary}</span>
                    <span className="mono">{t.executionProof.source}</span>
                  </div>
                  <div className="mono" style={{ marginTop: 4 }}>
                    digest {shortDigest(t.executionProof.proofDigest)}
                    {t.executionProof.signatureVerified ? " · Ed25519 ✓" : ""}
                    {t.executionProof.telemetry ? ` · ${t.executionProof.telemetry}` : ""}
                  </div>
                </div>
              )}

              {t.status === "verified" && (
                <div className="actions-group">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{ width: "auto" }}
                    disabled={settlingId === t.id}
                    onClick={() => onSettle(t.id)}
                  >
                    {settlingId === t.id ? "Waiting for Pi…" : `Settle ${t.amount.toFixed(2)} π`}
                  </button>
                </div>
              )}

              {t.history?.length > 0 && (
                <div style={{ marginTop: 10 }}>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() =>
                      setExpandedHistory((prev) => ({ ...prev, [t.id]: !prev[t.id] }))
                    }
                  >
                    {showHistory ? "Hide" : "Show"} negotiation log ({t.history.length})
                  </button>
                  {showHistory && (
                    <ul className="nego-log">
                      {[...t.history]
                        .slice()
                        .reverse()
                        .map((ev) => (
                          <li key={ev.id}>
                            <span className="mono">
                              r{ev.round} · {ev.type}
                            </span>
                            <span>{ev.message}</span>
                          </li>
                        ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          );
        })
      )}
    </div>
  );
}
