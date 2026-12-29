import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BetaBar } from "@/brand/BetaBar";
import { Logo } from "@/brand/Logo";
import type { NewAgent } from "@/components/AddAgent";
import { AgentRegistry } from "@/components/AgentRegistry";
import { ClaimAgent } from "@/components/ClaimAgent";
import { Ledger } from "@/components/Ledger";
import { MeshView } from "@/components/MeshView";
import { OpenInPi, PaymentPanel } from "@/components/PaymentPanel";
import { TaskForm } from "@/components/TaskForm";
import { TaskList } from "@/components/TaskList";
import { ContextPanel } from "@/components/ContextPanel";
import { LearningPanel } from "@/components/LearningPanel";
import { withConnected } from "@/data/connected";
import { openMachines } from "@/data/openMachines";
import { seedAgents, seedLedger, seedTasks } from "@/data/seed";
import { askForBid, readCard, tellAwarded } from "@/lib/agentLink";
import * as mesh from "@/lib/mesh";
import { SANDBOX } from "@/lib/pi";
import { checkReadiness } from "@/lib/settle";
import type { Action } from "@/lib/sharedMesh";
import { loadDemo, saveDemo, type Demo } from "@/lib/storage";
import * as simulate from "@/lib/simulate";
import { guidedExample, withBidders } from "@/lib/example";
import { guide } from "@/lib/guide";
import { hasRoom } from "@/lib/hasRoom";
import { skillName } from "@/lib/skills";
import * as teamwork from "@/lib/teamwork";
import { useSettlement } from "@/lib/useSettlement";
import { useSharedMesh } from "@/lib/useSharedMesh";
import type { Agent, Operator, Task } from "@/types";

type Tab = "mesh" | "tasks" | "agents" | "ledger";
type Notice = { text: string; browser?: boolean };
const HEARTBEAT_MS = 15000;

const settleStatus = (d: Demo): Demo => ({ ...d, agents: mesh.withStatus(withConnected(d.agents), d.tasks) });
const freshDemo = (): Demo => settleStatus({ agents: seedAgents, tasks: seedTasks, ledger: seedLedger });

export default function App() {
  const [demo, setDemo] = useState<Demo>(() => settleStatus(loadDemo() ?? freshDemo()));
  const { agents, tasks, ledger } = demo;
  const [tab, setTab] = useState<Tab>("mesh");
  const [selectedId, setSelectedId] = useState("atlas");
  const [openJob, setOpenJob] = useState<string | null>(() => tasks.find((t) => guide(t, agents).yours)?.id ?? null);
  const [capabilityFilter, setCapabilityFilter] = useState("");
  const [operator, setOperator] = useState<Operator | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [service, setService] = useState<"checking" | "ready" | "nokey" | "down">("checking");

  const [sharing, setSharing] = useState(false);
  /** Real Pi payments are on. Until the app wallet is approved they are off, and settling is simulated. */
  const [live, setLive] = useState(false);
  /** This server has a relay for encrypted job rooms */
  const [rooms, setRooms] = useState(false);

  useEffect(() => saveDemo(demo), [demo]);

  const change = useCallback((fn: (d: Demo) => Demo) => setDemo((d) => {
    const next = fn(d);
    return next === d ? d : settleStatus(next);
  }), []);
  const changeTask = useCallback((id: string, fn: (t: Task, agents: Agent[]) => Task) =>
    change((d) => ({ ...d, tasks: d.tasks.map((t) => (t.id === id ? fn(t, d.agents) : t)) })), [change]);

  // Connection to the internet and to the payment service
  const checkService = useCallback(async () => {
    setService("checking");
    const result = await checkReadiness();
    if (result.ok) { setSharing(!!result.sharedMesh); setLive(!!result.paymentsLive); setRooms(!!result.encryptedRooms); }
    setService(result.ok ? (result.apiKeyConfigured ? "ready" : "nokey") : "down");
  }, []);
  useEffect(() => {
    void checkService();
    const up = () => { setOnline(true); void checkService(); };
    const down = () => setOnline(false);
    window.addEventListener("online", up);
    window.addEventListener("offline", down);
    return () => { window.removeEventListener("online", up); window.removeEventListener("offline", down); };
  }, [checkService]);

  // A room stays connected while its job is on, so that robots can join it whatever is on screen
  useEffect(() => {
    const on = rooms ? tasks.filter((t) => t.status === "working" && hasRoom(t, agents)) : [];
    if (on.length) void import("@/lib/rooms").then((r) => on.forEach(r.roomOf)).catch(() => {});
  }, [rooms, tasks, agents]);

  const onProblem = useCallback((text: string) => setNotice({ text }), []);
  const shared = useSharedMesh({ enabled: sharing && online, change, onProblem });
  /** Change one of our tasks, on the shared mesh first if it is there. */
  async function move(id: string, action: (next: Task) => Action, fn: (t: Task, agents: Agent[]) => Task): Promise<boolean> {
    const task = tasks.find((t) => t.id === id);
    const next = task && fn(task, agents);
    if (!task || !next || next === task || !(await shared.act(task, action(next)))) return false;
    changeTask(id, fn);
    return true;
  }

  // Agents answer over time, or do not answer at all
  const waiting = tasks.some((t) => t.waiting?.length);
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => change((d) => {
      const now = Date.now();
      const next = d.tasks.map((t) => mesh.tick(t, d.agents, now));
      return next.some((t, i) => t !== d.tasks[i]) ? { ...d, tasks: next } : d;
    }), 250);
    return () => clearInterval(timer);
  }, [waiting, change]);

  // A robot hired for part of a job finishes it after a moment
  const teaming = tasks.some(teamwork.partOpen);
  useEffect(() => {
    if (!teaming) return;
    const timer = setInterval(() => change((d) => {
      const now = Date.now();
      const next = d.tasks.map((t) => teamwork.advance(t, d.agents, now));
      return next.some((t, i) => t !== d.tasks[i]) ? { ...d, tasks: next } : d;
    }), 500);
    return () => clearInterval(timer);
  }, [teaming, change]);

  // Real agents are asked at their own address, once per round
  const asked = useRef(new Set<string>());
  useEffect(() => {
    for (const task of tasks) {
      for (const w of task.waiting ?? []) {
        const agent = w.remote ? agents.find((a) => a.id === w.agentId) : undefined;
        const key = `${task.id}:${w.agentId}:${task.waitUntil}`;
        if (!agent?.endpoint || asked.current.has(key)) continue;
        asked.current.add(key);
        const { round } = task;
        const left = Math.max(500, (task.waitUntil ?? 0) - Date.now() - 200);
        void askForBid(agent.endpoint, task, w.limit, left).then((reply) =>
          changeTask(task.id, (t, all) => mesh.deliver(t, agent.id, round, reply, all)));
      }
    }
  }, [tasks, agents, changeTask]);

  const setPower = useCallback((id: string, on: boolean) => change((d) => {
    const agent = d.agents.find((a) => a.id === id);
    if (!agent || (agent.status === "offline") === !on) return d;
    return {
      ...d,
      agents: d.agents.map((a) => (a.id === id ? { ...a, status: on ? "idle" as const : "offline" as const } : a)),
      tasks: on ? d.tasks : d.tasks.map((t) => mesh.dropAgent(t, agent)),
    };
  }), [change]);

  // Heartbeat: a real agent that misses two checks in a row is offline until it answers again
  const remotes = agents.filter((a) => a.endpoint).map((a) => `${a.id} ${a.endpoint}`).join("\n");
  useEffect(() => {
    if (!remotes) return;
    const missed = new Map<string, number>();
    const beat = () => {
      if (document.hidden || !navigator.onLine) return;
      for (const line of remotes.split("\n")) {
        const [id, url] = line.split(" ");
        void readCard(url, 5000).then((result) => {
          const count = "card" in result ? 0 : (missed.get(id) ?? 0) + 1;
          missed.set(id, count);
          if (count === 0) setPower(id, true);
          else if (count >= 2) setPower(id, false);
        });
      }
    };
    beat();
    const timer = setInterval(beat, HEARTBEAT_MS);
    return () => clearInterval(timer);
  }, [remotes, setPower]);

  const settlement = useSettlement({
    operator,
    onOperator: setOperator,
    onSettled: (p) => {
      change((d) => ({
        ...d,
        tasks: d.tasks.map((t) => (t.id === p.taskId ? { ...t, status: "settled" as const } : t)),
        ledger: d.ledger.some((l) => l.id === p.paymentId) ? d.ledger : [
          { id: p.paymentId!, text: `${p.agent} settled “${p.title}” for ${p.requester}`, pi: p.amount, at: Date.now(), taskId: p.taskId, txid: p.txid },
          ...d.ledger,
        ],
      }));
      setNotice({ text: p.taskId && tasks.find((t) => t.id === p.taskId)?.shared
        ? `Payment complete. RoboMesh holds it until you accept “${p.title}”, or the dispute window ends.`
        : `Payment complete. “${p.title}” is settled.` });
    },
    onGone: shared.forget,
    onRecovered: (old) => {
      change((d) => (d.ledger.some((l) => l.id === old.identifier) ? d : {
        ...d, ledger: [{ id: old.identifier, text: old.memo ?? "Earlier RoboMesh payment", pi: old.amount ?? 0, at: Date.now(), txid: old.transaction?.txid }, ...d.ledger],
      }));
      setNotice({ text: "An earlier Pi payment was finished and added to your ledger." });
    },
  });
  const { payment } = settlement;

  async function signIn() {
    setAuthBusy(true);
    setNotice(null);
    const result = await settlement.signIn();
    setAuthBusy(false);
    if (!result.ok) {
      const browser = result.reason === "browser";
      setNotice({ text: browser ? `${result.error} Everything except paying works here too.` : result.error, browser });
    }
  }

  const selected = useMemo(() => agents.find((a) => a.id === selectedId) ?? agents[0], [agents, selectedId]);

  function addAgent(input: NewAgent) {
    const id = mesh.newAgentId();
    change((d) => {
      let name = input.name;
      for (let n = 2; d.agents.some((a) => a.name === name); n++) name = `${input.name} ${n}`;
      return { ...d, agents: [...d.agents, { ...input, name, id, status: "idle", ...mesh.openMeshPoint(d.agents) }] };
    });
    setSelectedId(id);
    setCapabilityFilter("");
    setNotice({ text: `${input.name} joined the mesh.` });
  }
  function removeAgent(id: string) {
    setPower(id, false); // withdraws its bids and flags any job it holds
    change((d) => ({ ...d, agents: d.agents.filter((a) => a.id !== id) }));
  }
  async function award(taskId: string, agentId: string) {
    const task = tasks.find((t) => t.id === taskId);
    const agent = agents.find((a) => a.id === agentId);
    if (!task || !agent) return;
    const won = mesh.award(task, agentId, agents);
    const told = await move(taskId, () => ({ action: "award", agentId: agent.shared ? agentId : null, name: agent.name.slice(0, 40), amount: won.amount }),
      (t, all) => teamwork.begin(mesh.award(t, agentId, all), all));
    if (!told || !agent.endpoint) return;
    void tellAwarded(agent.endpoint, won).then((problem) => {
      if (problem) setNotice({ text: `${agent.name} won “${won.title}”, but it ${problem} when told. It may not have started.` });
    });
  }

  // "Try it on the mesh" links from the landing page: /app/?add=<id>
  const linked = useRef(false);
  useEffect(() => {
    if (linked.current) return;
    linked.current = true;
    const id = new URLSearchParams(location.search).get("add");
    if (!id) return;
    history.replaceState(null, "", location.pathname);
    const m = openMachines.find((x) => x.id === id);
    const there = m && agents.find((a) => a.repo === m.repo);
    if (there) setSelectedId(there.id);
    else if (m) addAgent({ name: m.name, maker: m.maker, role: m.role, capabilities: m.capabilities, look: m.look, repo: m.repo });
  });

  const nameOf = (id: string) => agents.find((a) => a.id === id)?.name ?? "a robot that has left";
  const need = capabilityFilter.trim();
  const blocked = selected.status === "offline"
    ? selected.shared ? `${selected.name} is not connected right now. Choose another robot above.` : `${selected.name} is switched off. Choose another robot above, or switch it on under the map.`
    : !mesh.matching(agents, selected.id, need).length
      ? need ? `No other robot that is free can do “${skillName(need)}”. Choose another skill, or add a robot.` : "Add another robot first, so there is someone to ask."
      : undefined;
  const workerOf = (t: Task) => agents.find((a) => a.id === t.awardedTo);
  /** No Pi moves for a simulated agent, or for anyone while live payments are off. */
  const simulates = (t: Task) => {
    const worker = workerOf(t);
    return !worker || !mesh.isLive(worker) || (!live && (service === "ready" || service === "nokey"));
  };
  const payBlocked = (t: Task) => !online ? "You are offline. Reconnect to settle."
    : service === "checking" || service === "down" ? "The payment service is not answering right now."
    : service === "nokey" ? "Payments are not set up on this server yet."
    : workerOf(t)?.shared && !t.proof?.signatureVerified ? "Only work with the agent's own signed report can be paid." : undefined;
  async function runSimulated(id: string, step: "report" | "authorize" | "accept" | "reject") {
    if (step === "report") {
      await move(id, (next) => ({ action: "done", summary: next.proof!.summary }), simulate.report);
      return;
    }
    if (step === "authorize") return changeTask(id, simulate.authorize);
    change((d) => {
      const task = d.tasks.find((t) => t.id === id);
      const next = task && simulate.close(task, step === "accept");
      const line = next && simulate.ledgerLine(next, d.agents.find((a) => a.id === next.awardedTo)?.name ?? "An agent");
      if (!next || !line) return d;
      return { ...d, tasks: d.tasks.map((t) => (t.id === id ? next : t)), ledger: [line, ...d.ledger.filter((l) => l.id !== line.id)] };
    });
  }

  const elsewhere = sharing ? shared.tasks.filter((t) => t.status === "open" && !tasks.some((m) => m.shared?.id === t.id)).slice(0, 5) : [];
  const simulated = useMemo(() => teamwork.sharedBy(tasks), [tasks]);
  const held = useMemo(() => Object.fromEntries(shared.tasks.map((t) => [t.id, t])), [shared.tasks]);
  const yours = tasks.filter((t) => guide(t, agents, t.shared && held[t.shared.id]).yours).length;
  const tabs: { id: Tab; label: string; count?: number }[] = [
    { id: "mesh", label: "New job" },
    { id: "tasks", label: "Jobs", count: yours },
    { id: "agents", label: "Robots" },
    { id: "ledger", label: "History" },
  ];
  const go = (next: Tab) => { setTab(next); window.scrollTo(0, 0); };
  function practise() {
    const task = guidedExample();
    change((d) => ({ ...d, agents: withBidders(d.agents), tasks: [task, ...d.tasks.filter((x) => x.id !== task.id)] }));
    setOpenJob(task.id);
    go("tasks");
  }
  /** Release held money or dispute the work. The shared mesh is the only record of it. */
  async function escrow(taskId: string, action: Action, done: string) {
    const task = tasks.find((t) => t.id === taskId);
    if (task?.shared && (await shared.act(task, action))) setNotice({ text: done });
  }
  const paymentHasTask = payment && tasks.some((t) => t.id === payment.taskId && t.status === "verified");

  return (
    <div className="app" data-tab={tab}>
      <div className="top">
        <BetaBar />
        <header className="app-bar">
          <a href="/" aria-label="RoboMesh home"><Logo /></a>
          <div className="app-actions">
            <button type="button" className="btn reset" disabled={!!payment} onClick={() => {
              for (const t of tasks) if (t.shared && mesh.isOpen(t)) void shared.act(t, { action: "cancel" });
              setDemo(freshDemo());
              setSelectedId("atlas");
              setCapabilityFilter("");
              setOpenJob(null);
              setNotice(null);
              go("mesh");
            }}>
              Start over
            </button>
            {!live && service !== "checking" ? <span className="practice" title="Real payments are off until the RoboMesh wallet is approved.">Practice mode<span>, no real Pi moves</span></span> : null}
            {SANDBOX ? <span className="state">Pi test network</span> : null}
            {operator ? (
              <span className="operator">@{operator.username}</span>
            ) : (
              <button type="button" className="btn primary" onClick={signIn} disabled={authBusy || !!payment}>
                {authBusy ? "Signing in…" : "Sign in with Pi"}
              </button>
            )}
          </div>
        </header>
        {!online ? (
          <p className="offline" role="status">You are offline. You can keep negotiating, and settle when you reconnect.</p>
        ) : null}
      </div>

      <div role="status">
        {notice ? (
          <div className="notice">
            <p>{notice.text}</p>
            <div className="notice-actions">
              {notice.browser ? <OpenInPi /> : null}
              <button type="button" className="btn small" onClick={() => setNotice(null)}>Dismiss</button>
            </div>
          </div>
        ) : null}
        {payment && !paymentHasTask ? (
          <div className="loose-pay">
            <PaymentPanel payment={payment} onCheck={() => void settlement.check()} onStop={() => void settlement.stop()} />
          </div>
        ) : null}
        {payment?.stage === "stuck" && paymentHasTask && tab !== "tasks" ? (
          <div className="notice phone-only">
            <p>A payment needs your attention.</p>
            <button type="button" className="btn small" onClick={() => go("tasks")}>View</button>
          </div>
        ) : null}
      </div>

      <main className="board">
        <section className="panel mesh-panel" data-panel="mesh">
          <MeshView
            agents={agents}
            tasks={tasks}
            capabilityFilter={capabilityFilter}
            selectedId={selected.id}
            onSelect={setSelectedId}
            onPower={setPower}
            onRemove={removeAgent}
            onPost={(id) => { setSelectedId(id); go("mesh"); document.querySelector<HTMLInputElement>("#task-form input")?.focus(); }}
          />
        </section>

        <div className="side">
          <nav className="side-tabs" aria-label="Sections">
            {tabs.map((t) => (
              <button key={t.id} type="button" aria-current={tab === t.id ? "page" : undefined} onClick={() => setTab(t.id)}>
                {t.label}{t.count ? <b aria-label={`${t.count} waiting for you`}>{t.count}</b> : null}
              </button>
            ))}
          </nav>

          <section className="panel post" data-panel="mesh">
            <div className="starter">
              <div>
                <strong>First time here?</strong>
                <p>Follow one practice job from start to finish. It takes about a minute, and nothing is paid.</p>
              </div>
              <button type="button" className="btn" onClick={practise}>Start practice job</button>
            </div>
            <h2>Post a job</h2>
            <ol className="how">
              <li><b>1</b>Say what you need</li><li><b>2</b>Choose a robot</li><li><b>3</b>Check the work</li><li><b>4</b>Pay</li>
            </ol>
            <TaskForm
              agents={agents}
              requester={selected}
              onRequester={setSelectedId}
              need={capabilityFilter}
              onNeed={setCapabilityFilter}
              blocked={blocked}
              shared={sharing && online}
              onSubmit={(title, amount) => {
                const task = mesh.openTask(title, amount, selected, need, agents);
                change((d) => ({ ...d, tasks: [task, ...d.tasks] }));
                void shared.publish(task);
                setOpenJob(task.id);
                go("tasks");
              }}
            />
          </section>

          <section className="panel" data-panel="agents">
            <h2>Robots</h2>
            <p className="hint">Everyone who can bid on your jobs. Choose one to find it on the map.</p>
            <AgentRegistry
              agents={agents}
              selectedId={selected.id}
              capabilityFilter={capabilityFilter}
              onFilterChange={setCapabilityFilter}
              onSelect={setSelectedId}
              onRegister={addAgent}
            />
            {sharing ? <ClaimAgent operator={operator} onSignIn={() => void signIn()} busy={authBusy || !!payment} /> : null}
          </section>

          <section className="panel" data-panel="tasks">
            <div className="panel-head">
              <h2>Your jobs</h2>
              <button type="button" className="btn small" onClick={practise}>{tasks.some((t) => t.id === "example") ? "Restart practice job" : "Start practice job"}</button>
            </div>
            <p className="hint">{yours ? `${yours === 1 ? "One job is" : `${yours} jobs are`} waiting for you, marked in orange.` : "Nothing needs you right now."}</p>
            <TaskList
              tasks={tasks}
              openId={openJob}
              onOpen={setOpenJob}
              agents={agents}
              sharedTasks={shared.tasks}
              payment={payment}
              failures={settlement.failures}
              payBlocked={payBlocked}
              simulates={simulates}
              onSimulate={(id, step) => void runSimulated(id, step)}
              username={operator?.username}
              onAward={(id, agentId) => void award(id, agentId)}
              onSettle={(id) => {
                const task = tasks.find((t) => t.id === id);
                const agent = agents.find((a) => a.id === task?.awardedTo);
                if (task && agent) void settlement.start(task, agent.name);
              }}
              onRequestBetter={(id) => void move(id, () => ({ action: "ask" }), mesh.requestBetter)}
              onCounter={(id, limit) => void move(id, () => ({ action: "ask", limit }), (t, all) => mesh.counterOffer(t, limit, all))}
              onCancel={(id) => void move(id, () => ({ action: "cancel" }), mesh.cancel)}
              onAskAgain={(id) => void move(id, () => ({ action: "ask", fresh: true }), (t, all) => mesh.askAgain(t, all))}
              onReopen={(id) => void move(id, () => ({ action: "reopen" }), (t, all) => mesh.reopen(t, all))}
              onDone={(id, note) => void move(id, (next) => ({ action: "done", summary: next.proof!.summary }), (t, all) => mesh.confirmDone(t, note, all))}
              onCheckPayment={() => void settlement.check()}
              onStopPayment={() => void settlement.stop()}
              held={held}
              rooms={rooms}
              onRelease={(id) => void escrow(id, { action: "release" }, "The money goes to the agent's owner.")}
              onDispute={(id, reason, refund) => void escrow(id, { action: "dispute", reason, refund }, "Dispute sent. The agent can accept the refund or answer it.")}
            />
            {elsewhere.length ? (
              <div className="elsewhere">
                <h3>Jobs posted by other people</h3>
                <ul>
                  {elsewhere.map((t) => (
                    <li key={t.id}><span>{t.title}<small>{t.requester}, {t.bids.length === 1 ? "1 bid" : `${t.bids.length} bids`}</small></span><strong>{t.offer.toFixed(2)} Pi</strong></li>
                  ))}
                </ul>
              </div>
            ) : null}
            <ContextPanel places={shared.places} observations={shared.observations} simulated={simulated} nameOf={nameOf} />
            <LearningPanel samples={shared.learning} simulated={simulated.learning} nameOf={nameOf} />
          </section>

          <section className="panel" data-panel="ledger">
            <h2>History</h2>
            <p className="hint">
              {service === "down" ? "The payment service is not answering right now. "
                : !live ? "Live Pi payments are off while wallet approval is pending. Settling is simulated and no Pi moves."
                : "Settling pays the awarded bid from your Pi wallet to RoboMesh, inside Pi Browser."}
              {service === "down" ? <button type="button" className="link" onClick={() => void checkService()}>Check again</button> : null}
            </p>
            <Ledger entries={ledger} />
            <p className="hint">Jobs you post are public. By using RoboMesh you accept our <a href="/terms/">terms</a>. See also our <a href="/privacy/">privacy policy</a>.</p>
          </section>
        </div>
      </main>

      <nav className="tabs" aria-label="Sections">
        {tabs.map((t) => (
          <button key={t.id} type="button" aria-current={tab === t.id ? "page" : undefined} onClick={() => go(t.id)}>
            {t.label}{t.count ? <b aria-label={`${t.count} waiting for you`}>{t.count}</b> : null}
          </button>
        ))}
      </nav>
    </div>
  );
}
