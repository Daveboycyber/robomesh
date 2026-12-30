import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BetaBar } from "@/brand/BetaBar";
import { Logo } from "@/brand/Logo";
import { AddAgent, type NewAgent } from "@/components/AddAgent";
import { Activity } from "@/components/Activity";
import { ActivityPage } from "@/components/ActivityPage";
import { ClaimAgent } from "@/components/ClaimAgent";
import { Ledger } from "@/components/Ledger";
import { MeshView } from "@/components/MeshView";
import { OpenInPi, PaymentPanel } from "@/components/PaymentPanel";
import { TaskForm } from "@/components/TaskForm";
import { Icon } from "@/components/Icon";
import { JobDetail } from "@/components/JobDetail";
import { JobTable } from "@/components/JobTable";
import { RobotFacts, RobotTable } from "@/components/RobotTable";
import { QuickFind } from "@/components/QuickFind";
import { SettingsPage } from "@/components/SettingsPage";
import { PhoneTabs, Sidebar } from "@/components/Sidebar";
import { Head } from "@/components/Table";
import { Usage } from "@/components/Usage";
import { ContextPanel } from "@/components/ContextPanel";
import { LearningPanel } from "@/components/LearningPanel";
import { withConnected } from "@/data/connected";
import { openMachines } from "@/data/openMachines";
import { seedAgents, seedLedger, seedTasks } from "@/data/seed";
import { askForBid, readCard, tellAwarded } from "@/lib/agentLink";
import * as mesh from "@/lib/mesh";
import { SANDBOX } from "@/lib/pi";
import { checkReadiness } from "@/lib/settle";
import { loadSettings, overLimit, saveSettings, type Settings } from "@/lib/settings";
import { changeColours, useTheme } from "@/lib/theme";
import type { Action } from "@/lib/sharedMesh";
import { loadDemo, saveDemo, type Demo } from "@/lib/storage";
import * as simulate from "@/lib/simulate";
import { guidedExample, withBidders } from "@/lib/example";
import { hasRoom } from "@/lib/hasRoom";
import { doingNow, lastSaid, happenings, jobRow, roomNeeds, type Said } from "@/lib/jobs";
import { goTo, link, useRoute } from "@/lib/route";
import { skillName } from "@/lib/skills";
import * as teamwork from "@/lib/teamwork";
import { useSettlement } from "@/lib/useSettlement";
import { useSharedMesh } from "@/lib/useSharedMesh";
import type { Agent, Operator, Task } from "@/types";

const Messages = lazy(() => import("@/components/Messages"));
const RoomPanel = lazy(() => import("@/components/RoomPanel"));

type Notice = { text: string; browser?: boolean };
const HEARTBEAT_MS = 15000;

const settleStatus = (d: Demo): Demo => ({ ...d, agents: mesh.withStatus(withConnected(d.agents), d.tasks) });
const freshDemo = (): Demo => settleStatus({ agents: seedAgents, tasks: seedTasks, ledger: seedLedger });

export default function App() {
  const [demo, setDemo] = useState<Demo>(() => settleStatus(loadDemo() ?? freshDemo()));
  const { agents, tasks, ledger } = demo;
  const [route, go] = useRoute();
  /** The menu, on a phone */
  const [menu, setMenu] = useState(false);
  const [finding, setFinding] = useState(false);
  const [settings, setSettings] = useState(loadSettings);
  useEffect(() => saveSettings(settings), [settings]);
  const theme = useTheme(settings.theme);
  const [selectedId, setSelectedId] = useState(settings.requester);
  const [capabilityFilter, setCapabilityFilter] = useState("");
  const [operator, setOperator] = useState<Operator | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  useEffect(() => { if (route.view === "map" && route.id) setSelectedId(route.id); }, [route]);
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
  const [roomAsks, setRoomAsks] = useState<Record<string, string | null>>({});
  const [said, setSaid] = useState<Record<string, Said>>({});
  useEffect(() => {
    const on = rooms ? tasks.filter((t) => t.status === "working" && hasRoom(t, agents)) : [];
    if (!on.length) return;
    let gone = false;
    const stops: (() => void)[] = [];
    void import("@/lib/rooms").then(({ roomOf }) => {
      if (gone) return;
      for (const t of on) {
        const room = roomOf(t);
        const look = () => {
          const state = room.read(), asks = roomNeeds(state), words = lastSaid(state);
          setRoomAsks((all) => (all[t.id] === asks ? all : { ...all, [t.id]: asks }));
          setSaid((all) => (JSON.stringify(all[t.id]) === JSON.stringify(words) ? all : { ...all, [t.id]: words }));
        };
        stops.push(room.subscribe(look));
        look();
      }
    }).catch(() => {});
    return () => { gone = true; for (const stop of stops) stop(); };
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
    const over = overLimit(settings, won.amount, tasks);
    if (over) return setNotice({ text: over });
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
    if (m) go("robots");
    if (there) setSelectedId(there.id);
    else if (m) addAgent({ name: m.name, maker: m.maker, role: m.role, capabilities: m.capabilities, look: m.look, repo: m.repo });
  });

  const nameOf = (id: string) => agents.find((a) => a.id === id)?.name ?? "a robot that has left";
  const need = capabilityFilter.trim();
  const blocked = selected.status === "offline"
    ? selected.shared ? `${selected.name} is not connected right now. Choose another robot.` : `${selected.name} is switched off. Choose another robot, or switch it on under Robots and agents.`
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
  const rows = tasks.map((t) => jobRow(t, agents, t.shared && held[t.shared.id]));
  const events = useMemo(() => happenings(tasks), [tasks]);
  const withRoom = tasks.filter((t) => hasRoom(t, agents));
  const asks = withRoom.filter((t) => t.status === "working" && roomAsks[t.id]);
  const yours = rows.filter((r) => r.group === "yours");
  const counts = { jobs: yours.length, messages: asks.length };
  function practise() {
    const task = guidedExample();
    change((d) => ({ ...d, agents: withBidders(d.agents), tasks: [task, ...d.tasks.filter((x) => x.id !== task.id)] }));
    go("jobs", task.id);
  }
  /** Release held money or dispute the work. The shared mesh is the only record of it. */
  async function escrow(taskId: string, action: Action, done: string) {
    const task = tasks.find((t) => t.id === taskId);
    if (task?.shared && (await shared.act(task, action))) setNotice({ text: done });
  }
  const paymentHasTask = payment && tasks.some((t) => t.id === payment.taskId && t.status === "verified");
  function restart() {
    for (const t of tasks) if (t.shared && mesh.isOpen(t)) void shared.act(t, { action: "cancel" });
    setDemo(freshDemo());
    setSelectedId(settings.requester);
    setCapabilityFilter("");
    setNotice(null);
    setMenu(false);
    go("jobs");
  }

  function download() {
    const jobs = tasks.map(({ shared: at, ...t }) => ({ ...t, sharedId: at?.id })); // never the keys
    const file = new Blob([JSON.stringify({ savedAt: new Date().toISOString(), jobs, history: ledger, settings }, null, 2)], { type: "application/json" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: `robomesh-${new Date().toISOString().slice(0, 10)}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }
  const changeSettings = (part: Partial<Settings>) => {
    const apply = () => setSettings((s) => ({ ...s, ...part }));
    if ("theme" in part) changeColours(apply); else apply();
    if ("paused" in part || "perJob" in part) setNotice(null); // it may say that these stopped something
    if (part.requester) setSelectedId(part.requester);
  };

  // Tell the operator what has started to need them while they are looking at something else
  const needing = [...asks.map((t) => ({ key: `room ${t.id} ${roomAsks[t.id]}`, title: t.title, text: roomAsks[t.id]!, href: link("messages", t.id) })),
    ...yours.map((r) => ({ key: `${r.task.id} ${r.text}`, title: r.task.title, text: r.text, href: link("jobs", r.task.id) }))];
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    const before = known.current;
    known.current = new Set(needing.map((n) => n.key));
    if (!before || !settings.notify || !document.hidden || !("Notification" in window) || Notification.permission !== "granted") return;
    for (const n of needing) {
      if (before.has(n.key)) continue;
      try {
        const note = new Notification(n.title, { body: n.text, tag: n.href, icon: "/brand/robomesh-icon-512.png" });
        note.onclick = () => { window.focus(); goTo(n.href); note.close(); };
      } catch { /* phones only allow this from a service worker */ }
    }
  });

  const { view, id } = route;
  const job = view === "jobs" || view === "messages" ? tasks.find((t) => t.id === id) : undefined;
  const robot = view === "robots" ? agents.find((a) => a.id === id) : undefined;
  const missing = <p className="empty">This is not here any more. It may have been removed, or belong to another browser.</p>;
  const roomsOff = service === "checking" ? "Checking whether encrypted rooms are on." : "Encrypted rooms are not switched on for this server yet. Jobs work without them.";

  function screen() {
    switch (view) {
      case "new": return (
        <>
          <Head title="New job" back={{ href: link("jobs"), label: "Jobs" }} />
          <div className="body-pad post">
            <ol className="how">
              <li><b>1</b>Say what you need</li><li><b>2</b>Choose a robot</li><li><b>3</b>Check the work</li><li><b>4</b>Pay</li>
            </ol>
            <TaskForm
              agents={agents}
              requester={selected}
              onRequester={setSelectedId}
              need={capabilityFilter}
              onNeed={setCapabilityFilter}
              blocked={settings.paused ? "New work is paused. Turn it back on in Settings." : blocked}
              offer={settings.offer}
              overLimit={(price) => overLimit(settings, price, tasks)}
              shared={sharing && online}
              onSubmit={(title, amount) => {
                const task = mesh.openTask(title, amount, selected, need, agents);
                change((d) => ({ ...d, tasks: [task, ...d.tasks] }));
                void shared.publish(task);
                go("jobs", task.id);
              }}
            />
          </div>
        </>
      );
      case "robots": {
        if (id) return (
          <>
            <Head title={robot?.name ?? "Robot"} back={{ href: link("robots"), label: "Robots and agents" }}>
              {robot ? <button type="button" className="btn primary" disabled={robot.status === "offline"} onClick={() => helpFor(robot.id)}>Get help for {robot.name}</button> : null}
            </Head>
            <div className="body-pad">
              {robot ? (
                <>
                  <RobotFacts agent={robot} now={doingNow(robot, tasks, said)} />
                  <div className="task-actions">
                    <a className="btn small" href={link("map", robot.id)}>Find on the map</a>
                    {robot.endpoint || robot.shared ? null : <button type="button" className="btn small" onClick={() => setPower(robot.id, robot.status === "offline")}>{robot.status === "offline" ? "Switch on" : "Switch off"}</button>}
                    {robot.endpoint || robot.repo ? <button type="button" className="btn small plain" onClick={() => { removeAgent(robot.id); go("robots"); }}>Remove</button> : null}
                  </div>
                  <h2 className="sub">Its jobs</h2>
                  {(() => {
                    const its = rows.filter((r) => r.robot?.id === robot.id);
                    return its.length ? <ul className="links">{its.map((r) => <li key={r.task.id}><a href={link("jobs", r.task.id)}>{r.task.title}</a><span>{r.state}</span></li>)}</ul> : <p className="empty">None of your jobs yet.</p>;
                  })()}
                </>
              ) : missing}
            </div>
          </>
        );
        return (
          <>
            <Head title="Robots and agents"><a className="btn" href={link("map")}>See them on the map</a></Head>
            <RobotTable agents={agents} now={(a) => doingNow(a, tasks, said)} />
            <div className="body-pad">
              <AddAgent agents={agents} onAdd={addAgent} />
              {sharing ? <ClaimAgent operator={operator} onSignIn={() => void signIn()} busy={authBusy || !!payment} /> : null}
            </div>
          </>
        );
      }
      case "map": return (
        <>
          <Head title="Live map" />
          <MeshView theme={theme}
            agents={agents}
            tasks={tasks}
            capabilityFilter={capabilityFilter}
            selectedId={selected.id}
            onSelect={setSelectedId}
            onPower={setPower}
            onRemove={removeAgent}
            onPost={helpFor}
          />
        </>
      );
      case "messages": return id ? (
        <>
          <Head title={job?.title ?? "Messages"} back={{ href: link("messages"), label: "Messages" }}>
            {job ? <a className="btn" href={link("jobs", job.id)}>Open the job</a> : null}
          </Head>
          <div className="body-pad">
            {!job ? missing : !rooms || !hasRoom(job, agents) ? <p className="empty">{rooms ? "This job has no encrypted room." : roomsOff}</p>
              : <Suspense fallback={<p className="hint">Opening the encrypted room…</p>}><RoomPanel key={job.id} task={job} /></Suspense>}
          </div>
        </>
      ) : (
        <>
          <Head title="Messages" />
          {!rooms ? <p className="empty">{roomsOff}</p>
            : withRoom.length ? <Suspense fallback={<p className="empty">Opening your rooms…</p>}><Messages tasks={withRoom} /></Suspense>
            : <p className="empty">No rooms yet. When you choose a connected robot that signs its work, an encrypted room opens for the job. Simulated robots do not have one.</p>}
          <p className="foot">Only you and the robots on a job can read its messages. RoboMesh cannot.</p>
        </>
      );
      case "activity": return (
        <ActivityPage items={events} finished={rows.filter((r) => r.group === "done")}
          busy={agents.flatMap((agent) => { const now = agent.status === "working" ? doingNow(agent, tasks, said) : null; return now ? [{ agent, now }] : []; })} />
      );
      case "knowledge": return (
        <>
          <Head title="Shared knowledge" />
          <div className="body-pad">
            <ContextPanel places={shared.places} observations={shared.observations} simulated={simulated} nameOf={nameOf} />
            <LearningPanel samples={shared.learning} simulated={simulated.learning} nameOf={nameOf} />
          </div>
        </>
      );
      case "payments": return (
        <>
          <Head title="Payments" />
          <div className="body-pad">
            <p className="hint">
              {service === "down" ? "The payment service is not answering right now. "
                : !live ? "Live Pi payments are off while wallet approval is pending. Settling is simulated and no Pi moves."
                : "Settling pays the awarded bid from your Pi wallet to RoboMesh, inside Pi Browser."}
              {service === "down" ? <button type="button" className="link" onClick={() => void checkService()}>Check again</button> : null}
            </p>
            <Ledger entries={ledger} />
            <p className="hint">Jobs you post are public. By using RoboMesh you accept our <a href="/terms/">terms</a>. See also our <a href="/privacy/">privacy policy</a>.</p>
          </div>
        </>
      );
      case "usage": return <><Head title="Usage" /><Usage tasks={tasks} ledger={ledger} agents={agents} settings={settings} /></>;
      case "settings": return (
        <>
          <Head title="Settings" />
          <SettingsPage settings={settings} onChange={changeSettings} agents={agents} operator={operator} busy={authBusy || !!payment}
            onSignIn={() => void signIn()} onSignOut={() => setOperator(null)} onDownload={download} onRestart={restart} />
        </>
      );
      default: return id ? (
        <>
          <Head title={job?.title ?? "Job"} back={{ href: link("jobs"), label: "Jobs" }}>{job ? <strong className="price">{job.amount.toFixed(2)} Pi</strong> : null}</Head>
          <div className="body-pad">
            {job ? (
              <JobDetail
                key={job.id}
                task={job}
                agents={agents}
                sharedTasks={shared.tasks}
                payment={payment}
                failures={settlement.failures}
                payBlocked={payBlocked}
                simulates={simulates}
                onSimulate={(taskId, step) => void runSimulated(taskId, step)}
                username={operator?.username}
                onAward={(taskId, agentId) => void award(taskId, agentId)}
                onSettle={(taskId) => {
                  const task = tasks.find((t) => t.id === taskId);
                  const agent = agents.find((a) => a.id === task?.awardedTo);
                  if (task && agent) void settlement.start(task, agent.name);
                }}
                onRequestBetter={(taskId) => void move(taskId, () => ({ action: "ask" }), mesh.requestBetter)}
                onCounter={(taskId, limit) => void move(taskId, () => ({ action: "ask", limit }), (t, all) => mesh.counterOffer(t, limit, all))}
                onCancel={(taskId) => void move(taskId, () => ({ action: "cancel" }), mesh.cancel)}
                onAskAgain={(taskId) => void move(taskId, () => ({ action: "ask", fresh: true }), (t, all) => mesh.askAgain(t, all))}
                onReopen={(taskId) => void move(taskId, () => ({ action: "reopen" }), (t, all) => mesh.reopen(t, all))}
                onDone={(taskId, note) => void move(taskId, (next) => ({ action: "done", summary: next.proof!.summary }), (t, all) => mesh.confirmDone(t, note, all))}
                onCheckPayment={() => void settlement.check()}
                onStopPayment={() => void settlement.stop()}
                held={held}
                rooms={rooms}
                onRelease={(taskId) => void escrow(taskId, { action: "release" }, "The money goes to the agent's owner.")}
                onDispute={(taskId, reason, refund) => void escrow(taskId, { action: "dispute", reason, refund }, "Dispute sent. The agent can accept the refund or answer it.")}
              />
            ) : missing}
          </div>
        </>
      ) : (
        <>
          <Head title="Jobs"><a className="btn primary" href={link("new")}><Icon name="plus" />New job</a></Head>
          <JobTable rows={rows} />
          {elsewhere.length ? (
            <div className="elsewhere">
              <h2 className="sub">Jobs posted by other people</h2>
              <ul>
                {elsewhere.map((t) => (
                  <li key={t.id}><span>{t.title}<small>{t.requester}, {t.bids.length === 1 ? "1 bid" : `${t.bids.length} bids`}</small></span><strong>{t.offer.toFixed(2)} Pi</strong></li>
                ))}
              </ul>
            </div>
          ) : null}
        </>
      );
    }
  }
  function helpFor(agentId: string) { setSelectedId(agentId); go("new"); }

  const connections: [string, string, string][] = [
    ["Shared mesh", !online || service === "down" ? "No connection" : service === "checking" ? "Checking" : sharing ? "Connected" : "This browser only", sharing && online && service !== "down" ? "on" : "off"],
    ["Encrypted rooms", rooms ? "On" : service === "checking" ? "Checking" : "Off", rooms ? "on" : "off"],
    ["Pi payments", live ? "Live" : "Practice only", live ? "on" : "off"],
  ];

  return (
    <div className={`app${menu ? " menu-open" : ""}`}>
      <div className="top">
        <BetaBar />
        <header className="app-bar">
          <a href="/" aria-label="RoboMesh home"><Logo /></a>
          <div className="app-actions">
            {!live && service !== "checking" ? <span className="practice" title="Real payments are off until the RoboMesh wallet is approved.">Practice mode<span>, no real Pi moves</span></span> : null}
            <button type="button" className="theme" aria-label={theme === "dark" ? "Use light mode" : "Use dark mode"} title={theme === "dark" ? "Light mode" : "Dark mode"}
              onClick={() => changeSettings({ theme: theme === "dark" ? "light" : "dark" })}><Icon key={theme} name={theme === "dark" ? "sun" : "moon"} /></button>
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
        {payment?.stage === "stuck" && paymentHasTask && job?.id !== payment.taskId ? (
          <div className="notice">
            <p>A payment needs your attention.</p>
            <a className="btn small" href={link("jobs", payment.taskId)}>View</a>
          </div>
        ) : null}
      </div>

      <div className={`board${view === "activity" ? " full" : ""}`}>
        <Sidebar view={view} counts={counts} onGo={() => setMenu(false)}>
          <div className="whoami"><small>Operator</small><strong>{operator ? `@${operator.username}` : "Not signed in"}</strong></div>
          <button type="button" className="find-open" onClick={() => setFinding(true)}><Icon name="search" />Find anything<kbd aria-hidden="true">Ctrl K</kbd></button>
        </Sidebar>

        <main className={view === "activity" ? "stack" : "panel"} key={`${view}/${id ?? ""}`}>{screen()}</main>

        {view === "activity" ? null : <aside className="rail" aria-label="Overview">
          {tasks.some((t) => t.id === "example") ? null : (
            <section className="starter">
              <h2>First time here?</h2>
              <p>Follow one practice job from start to finish. It takes about a minute, and nothing is paid.</p>
              <button type="button" className="btn" onClick={practise}>Start practice job</button>
            </section>
          )}
          <section className="panel">
            <h2>Needs you</h2>
            {settings.paused ? <p className="blocked">New work is paused. <a href={link("settings")}>Settings</a></p> : null}
            {asks.length || yours.length ? (
              <ul className="links">
                {asks.map((t) => <li key={`room-${t.id}`}><i className="dot hot" /><span><a href={link("messages", t.id)}>{t.title}</a><small>{roomAsks[t.id]}</small></span></li>)}
                {yours.slice(0, 5).map((r) => <li key={r.task.id}><i className="dot hot" /><span><a href={link("jobs", r.task.id)}>{r.task.title}</a><small>{r.text}</small></span></li>)}
              </ul>
            ) : <p className="empty">Nothing needs you right now.</p>}
          </section>
          <section className="panel"><h2>Recent activity</h2><Activity items={events} short={5} /></section>
          <section className="panel">
            <h2>Connections</h2>
            <dl className="connections">{connections.map(([name, state, dot]) => <div key={name}><dt>{name}</dt><dd><i className={`dot ${dot}`} />{state}</dd></div>)}</dl>
          </section>
        </aside>}
      </div>

      <QuickFind open={finding} onOpen={setFinding} tasks={tasks} agents={agents} />
      <PhoneTabs view={view} counts={counts} open={menu} onMore={() => setMenu(!menu)} onGo={() => setMenu(false)} />
    </div>
  );
}
