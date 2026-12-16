import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MeshView } from "@/components/MeshView";
import { AgentRegistry } from "@/components/AgentRegistry";
import { TaskForm } from "@/components/TaskForm";
import { TaskList } from "@/components/TaskList";
import { Ledger } from "@/components/Ledger";
import { authenticatePi } from "@/lib/pi";
import {
  approvePayment,
  completePayment,
  fetchSharedMesh,
  lockSettlement,
  resetSharedMeshApi,
  resumePayment,
  submitExecutionProof,
  syncAgentToMesh,
  syncSettledToMesh,
  syncTaskToMesh,
  verifyPiSession,
} from "@/lib/settle";
import {
  applyServerMeshSnapshot,
  awardTaskInState,
  broadcastTaskInState,
  cancelTaskInState,
  completeSettlementInState,
  counterOfferInState,
  createInitialMeshState,
  loadPersistedMeshState,
  recordPendingSettlementInState,
  registerAgentInState,
  requestBetterInState,
  savePersistedMeshState,
  verifyExecutionInState,
  type PersistedMeshState,
} from "@/lib/mesh";
import type { Agent, Operator } from "@/types";

export default function App() {
  const [mesh, setMesh] = useState<PersistedMeshState>(() =>
    loadPersistedMeshState(typeof window !== "undefined" ? window.localStorage : null)
  );
  const meshRef = useRef(mesh);
  meshRef.current = mesh;
  const mutationSeqRef = useRef(0);

  const [capabilityFilter, setCapabilityFilter] = useState("");
  const [operator, setOperator] = useState<Operator | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [payReady, setPayReady] = useState<boolean | null>(null);
  const [sandboxMode, setSandboxMode] = useState(false);
  const [settlingId, setSettlingId] = useState<string | null>(null);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);

  useEffect(() => {
    savePersistedMeshState(mesh, typeof window !== "undefined" ? window.localStorage : null);
  }, [mesh]);

  useEffect(() => {
    fetch("/api/readiness")
      .then((r) => r.json())
      .then((data: { apiKeyConfigured?: boolean; sandbox?: boolean }) => {
        setPayReady(Boolean(data.apiKeyConfigured));
        setSandboxMode(Boolean(data.sandbox));
      })
      .catch(() => setPayReady(false));
  }, []);

  const refreshSharedMesh = useCallback(async () => {
    const seqAtStart = mutationSeqRef.current;
    try {
      const res = await fetchSharedMesh();
      if (res.ok && res.mesh && seqAtStart === mutationSeqRef.current) {
        setMesh((prev) => applyServerMeshSnapshot(prev, res.mesh));
      }
    } catch {
      // Offline / static fallback: keep localStorage state.
    }
  }, []);

  useEffect(() => {
    void refreshSharedMesh();
    const timer = window.setInterval(() => {
      void refreshSharedMesh();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [refreshSharedMesh]);

  const visibleAgents = useMemo(() => {
    if (!capabilityFilter.trim()) return mesh.agents;
    const q = capabilityFilter.trim().toLowerCase();
    return mesh.agents.filter((a) => a.capabilities.some((c) => c.toLowerCase().includes(q)));
  }, [mesh.agents, capabilityFilter]);

  const selected = useMemo(
    () => mesh.agents.find((a) => a.id === mesh.selectedAgentId) ?? mesh.agents[0],
    [mesh.agents, mesh.selectedAgentId]
  );

  const telemetry = useMemo(() => {
    const liveExternal = mesh.agents.filter((a) => a.source === "external").length;
    const busyCount = mesh.agents.filter((a) => a.status !== "idle" && a.status !== "offline").length;
    const openCount = mesh.tasks.filter((t) => t.status === "open" || t.status === "negotiating").length;
    const workingCount = mesh.tasks.filter((t) => t.status === "working" || t.status === "awarded").length;
    const verifiedTasks = mesh.tasks.filter((t) => t.status === "verified");
    const verifiedPi = verifiedTasks.reduce((sum, t) => sum + t.amount, 0);
    const settledPi = mesh.ledger.reduce((sum, l) => sum + l.pi, 0);
    return {
      totalAgents: mesh.agents.length,
      liveExternal,
      busyCount,
      openCount,
      workingCount,
      verifiedCount: verifiedTasks.length,
      verifiedPi,
      settledCount: mesh.ledger.length,
      settledPi,
    };
  }, [mesh.agents, mesh.tasks, mesh.ledger]);

  const inPiBrowser =
    typeof navigator !== "undefined" && /PiBrowser/i.test(navigator.userAgent);

  const selectAgent = useCallback((id: string) => {
    setMesh((prev) => ({ ...prev, selectedAgentId: id }));
  }, []);

  const signIn = useCallback(async () => {
    setAuthBusy(true);
    setNotice(null);
    const result = await authenticatePi(
      ["username", "payments"],
      (payment) => {
        void resumePayment(payment.identifier, payment.transaction?.txid).then((resumed) => {
          if (resumed.ok && resumed.fulfilled) {
            const targetTaskId = resumed.taskId ?? payment.metadata?.taskId;
            setMesh((prev) => {
              const next = completeSettlementInState(prev, {
                intentId: resumed.intentId ?? payment.metadata?.intentId,
                taskId: targetTaskId,
                amount: resumed.amount,
                txid: resumed.txid ?? payment.transaction?.txid,
              });
              return next.state;
            });
            if (targetTaskId && resumed.amount) {
              void syncSettledToMesh({
                taskId: targetTaskId,
                amount: resumed.amount,
                txid: resumed.txid ?? payment.transaction?.txid,
                intentId: resumed.intentId ?? payment.metadata?.intentId,
              });
            }
            setNotice("An interrupted Pi payment was completed and recorded on the ledger.");
          }
        });
      },
      sandboxMode
    );
    if (!result) {
      setAuthBusy(false);
      setNotice("Pi sign-in only runs inside Pi Browser. You can still test the full mesh workflow here.");
      return;
    }

    const verified = await verifyPiSession(result.accessToken).catch(() => null);
    setAuthBusy(false);
    if (verified?.ok) {
      setOperator({
        username: verified.username,
        uid: verified.uid,
        accessToken: result.accessToken,
        sessionToken: verified.sessionToken ?? undefined,
        verified: true,
      });
    } else {
      setOperator({
        username: result.username,
        uid: result.uid,
        accessToken: result.accessToken,
        verified: false,
      });
      setNotice("Signed in via Pi SDK, but server verification could not complete.");
    }
  }, [sandboxMode]);

  const registerAgent = useCallback(
    (input: Omit<Agent, "id" | "x" | "y" | "status" | "reputation">) => {
      mutationSeqRef.current += 1;
      const next = registerAgentInState(meshRef.current, input);
      const created = next.agents[next.agents.length - 1];
      setMesh(next);
      setCapabilityFilter("");
      if (created) {
        void syncAgentToMesh(created).catch(() => undefined);
      }
    },
    []
  );

  const broadcastTask = useCallback(
    (title: string, amount: number) => {
      mutationSeqRef.current += 1;
      const next = broadcastTaskInState(meshRef.current, title, amount, capabilityFilter);
      const created = next.tasks[0];
      setMesh(next);
      if (created) {
        void syncTaskToMesh(created)
          .then((res) => {
            if (res.ok && res.mesh) setMesh((prev) => applyServerMeshSnapshot(prev, res.mesh!));
          })
          .catch(() => undefined);
      }
    },
    [capabilityFilter]
  );

  const syncTaskById = useCallback((next: PersistedMeshState, taskId: string) => {
    mutationSeqRef.current += 1;
    const task = next.tasks.find((t) => t.id === taskId);
    if (task) {
      void syncTaskToMesh(task)
        .then((res) => {
          if (res.ok && res.mesh) setMesh((prev) => applyServerMeshSnapshot(prev, res.mesh!));
        })
        .catch(() => undefined);
    }
  }, []);

  const requestBetter = useCallback(
    (taskId: string) => {
      const next = requestBetterInState(meshRef.current, taskId);
      setMesh(next);
      syncTaskById(next, taskId);
    },
    [syncTaskById]
  );

  const counterOffer = useCallback(
    (taskId: string, maxAmount: number) => {
      const next = counterOfferInState(meshRef.current, taskId, maxAmount);
      setMesh(next);
      syncTaskById(next, taskId);
    },
    [syncTaskById]
  );

  const cancelTask = useCallback(
    (taskId: string) => {
      const next = cancelTaskInState(meshRef.current, taskId);
      setMesh(next);
      syncTaskById(next, taskId);
    },
    [syncTaskById]
  );

  const award = useCallback(
    (taskId: string, agentId: string) => {
      const next = awardTaskInState(meshRef.current, taskId, agentId);
      setMesh(next);
      syncTaskById(next, taskId);
    },
    [syncTaskById]
  );

  const verifyExecution = useCallback(
    async (taskId: string, summary: string, telemetryText?: string) => {
      const task = meshRef.current.tasks.find((t) => t.id === taskId);
      if (!task?.awardedTo || verifyingId) return;
      setVerifyingId(taskId);
      setNotice(null);

      try {
        await syncTaskToMesh(task).catch(() => undefined);
        const result = await submitExecutionProof({
          taskId,
          summary,
          telemetry: telemetryText,
          operatorAttest: true,
        });
        if (!result.ok) {
          setNotice(result.error);
          return;
        }
        setMesh((prev) => verifyExecutionInState(prev, taskId, result.executionProof));
      } catch {
        setNotice("Could not reach /api/work to verify execution.");
      } finally {
        setVerifyingId(null);
      }
    },
    [verifyingId]
  );

  const settle = useCallback(
    async (taskId: string) => {
      const task = mesh.tasks.find((t) => t.id === taskId);
      if (!task?.awardedTo || settlingId) return;
      if (task.status !== "verified") {
        setNotice("Verify execution proof before settling this task.");
        return;
      }
      const worker = mesh.agents.find((a) => a.id === task.awardedTo);
      const awardedAgent = worker?.name ?? task.awardedTo;
      setSettlingId(taskId);
      setNotice(null);
      const locked = await lockSettlement({
        taskId,
        title: task.title,
        amount: task.amount,
        awardedAgent,
        proofDigest: task.executionProof?.proofDigest,
        sessionToken: operator?.sessionToken,
      });
      if (!locked.ok) {
        setSettlingId(null);
        setNotice(locked.error);
        return;
      }

      setMesh((prev) =>
        recordPendingSettlementInState(prev, {
          intentId: locked.intentId,
          taskId,
          title: task.title,
          requester: task.requester,
          awardedAgentId: task.awardedTo!,
          awardedAgent,
          amount: locked.amount,
          createdAt: Date.now(),
        })
      );

      if (!window.Pi?.createPayment) {
        setSettlingId(null);
        setNotice(
          `Settlement is locked at ${locked.amount.toFixed(2)} π. Open RoboMesh in Pi Browser to pay.`
        );
        return;
      }
      window.Pi.createPayment(
        {
          amount: locked.amount,
          memo: locked.memo,
          metadata: {
            intentId: locked.intentId,
            proof: locked.proof,
            taskId: locked.taskId,
            uid: locked.uid,
          },
        },
        {
          onReadyForServerApproval: (paymentId) => {
            void approvePayment(paymentId).then((result) => {
              if (!result.ok) setNotice(result.error);
            });
          },
          onReadyForServerCompletion: (paymentId, txid) => {
            void completePayment(paymentId, txid).then((result) => {
              setSettlingId(null);
              if (!result.ok) {
                setNotice(result.error);
                return;
              }
              setMesh((prev) =>
                completeSettlementInState(prev, {
                  intentId: locked.intentId,
                  taskId,
                  amount: locked.amount,
                  txid,
                }).state
              );
              void syncSettledToMesh({
                taskId,
                amount: locked.amount,
                txid,
                intentId: locked.intentId,
              }).catch(() => undefined);
              setNotice(
                result.already
                  ? "This settlement was already completed."
                  : "Pi payment completed. Task settled."
              );
            });
          },
          onCancel: () => {
            setSettlingId(null);
            setNotice("Payment cancelled. The task stays verified until you settle.");
          },
          onError: (error) => {
            setSettlingId(null);
            setNotice(error?.message || "Pi payment failed.");
          },
        }
      );
    },
    [mesh.tasks, mesh.agents, settlingId, operator]
  );

  const reset = useCallback(() => {
    mutationSeqRef.current += 1;
    setMesh(createInitialMeshState());
    setCapabilityFilter("");
    setNotice(null);
    void resetSharedMeshApi()
      .then((res) => {
        if (res.ok && res.mesh) setMesh((prev) => applyServerMeshSnapshot(prev, res.mesh!));
      })
      .catch(() => undefined);
  }, []);

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand">
          <div className="brand-mark">R</div>
          <div>
            <div className="brand-title">RoboMesh</div>
            <div className="brand-sub">Autonomous Coordination · Pi Settlement</div>
          </div>
        </div>

        <div className="header-actions">
          <span className={`sys-pill ${inPiBrowser ? "ok" : ""}`}>
            <span className="dot" />
            {inPiBrowser ? "Pi Browser" : "Web Console"}
          </span>
          <span className={`sys-pill ${payReady ? "ok" : "warn"}`}>
            <span className="dot" />
            {payReady
              ? sandboxMode
                ? "Pi Sandbox Ready"
                : "Pi Mainnet Ready"
              : "Pay Key Unset"}
          </span>
          {operator && (
            <span className="user-chip">
              @{operator.username}
              {operator.verified ? " ✓" : ""}
            </span>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={signIn}
            disabled={authBusy || !!operator}
          >
            {operator ? "Signed in" : authBusy ? "Signing in…" : "Sign in with Pi"}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={reset}>
            Reset
          </button>
        </div>
      </header>

      {notice && (
        <div className="notice-bar" role="status">
          <span>{notice}</span>
          <button
            type="button"
            className="notice-close"
            aria-label="Dismiss notice"
            onClick={() => setNotice(null)}
          >
            ×
          </button>
        </div>
      )}

      <div className="workspace">
        <section className="kpi-strip" aria-label="Mesh telemetry">
          <div className="kpi-card">
            <div className="kpi-label">Mesh Nodes</div>
            <div className="kpi-value">{telemetry.totalAgents} Online</div>
            <div className="kpi-sub">
              {telemetry.busyCount} active · {telemetry.liveExternal} live API
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Coordination</div>
            <div className="kpi-value">
              {telemetry.openCount} Open · {telemetry.workingCount} Work
            </div>
            <div className="kpi-sub">multi-round bidding</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Verified Queue</div>
            <div className="kpi-value">{telemetry.verifiedCount} Ready</div>
            <div className="kpi-sub">{telemetry.verifiedPi.toFixed(2)} π attested</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Settled Volume</div>
            <div className="kpi-value">{telemetry.settledPi.toFixed(2)} π</div>
            <div className="kpi-sub">{telemetry.settledCount} ledger records</div>
          </div>
        </section>

        <main className="main">
          <div className="stack">
            <section className="panel">
              <div className="panel-head">
                <h2>Live mesh</h2>
                <span className="mono">
                  {visibleAgents.length}/{mesh.agents.length} visible
                </span>
              </div>
              <MeshView
                agents={visibleAgents.length ? visibleAgents : mesh.agents}
                tasks={mesh.tasks}
                selectedId={mesh.selectedAgentId}
                onSelect={selectAgent}
              />
            </section>

            <section className="panel">
              <div className="panel-head">
                <h2>Agent registry</h2>
                <span className="mono">{mesh.agents.length} registered</span>
              </div>
              <AgentRegistry
                agents={mesh.agents}
                selectedId={mesh.selectedAgentId}
                capabilityFilter={capabilityFilter}
                onFilterChange={setCapabilityFilter}
                onSelect={selectAgent}
                onRegister={registerAgent}
              />
            </section>
          </div>

          <div className="stack">
            <section className="panel">
              <div className="panel-head">
                <h2>Dispatch mission</h2>
                <span className="mono">
                  From {selected?.name ?? "—"}
                  {capabilityFilter ? ` · “${capabilityFilter}”` : ""}
                </span>
              </div>
              <TaskForm onSubmit={broadcastTask} />
            </section>

            <section className="panel">
              <div className="panel-head">
                <h2>Tasks & negotiation</h2>
                <span className="mono">{mesh.tasks.length} total</span>
              </div>
              <TaskList
                tasks={mesh.tasks}
                agents={mesh.agents}
                settlingId={settlingId}
                verifyingId={verifyingId}
                onAward={award}
                onVerify={(id, summary, telemetryText) =>
                  void verifyExecution(id, summary, telemetryText)
                }
                onSettle={(id) => void settle(id)}
                onRequestBetter={requestBetter}
                onCounter={counterOffer}
                onCancel={cancelTask}
              />
            </section>

            <section className="panel">
              <div className="panel-head">
                <h2>Settlement ledger</h2>
                <span className="mono">{telemetry.settledPi.toFixed(2)} π total</span>
              </div>
              <Ledger entries={mesh.ledger} />
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
