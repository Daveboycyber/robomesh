import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BetaBar } from "@/brand/BetaBar";
import { Logo } from "@/brand/Logo";
import { AddAgent, type NewAgent } from "@/components/AddAgent";
import { ActivityDetail, ActivityPage, ActivitySide } from "@/components/ActivityPage";
import { ClaimAgent } from "@/components/ClaimAgent";
import { Ledger } from "@/components/Ledger";
import { Home } from "@/components/Home";
import { JobStage, LiveMap, type Quick } from "@/components/LiveMap";
import { OpenInPi, PaymentPanel } from "@/components/PaymentPanel";
import { TaskForm } from "@/components/TaskForm";
import { Icon } from "@/components/Icon";
import { JobDetail } from "@/components/JobDetail";
import { JobTable } from "@/components/JobTable";
import { RobotPage } from "@/components/RobotPage";
import { RobotTable } from "@/components/RobotTable";
import { Command } from "@/components/Command";
import { SettingsPage } from "@/components/SettingsPage";
import { PhoneTabs, Sidebar, SideToggle, usePhone, type Inside } from "@/components/Sidebar";
import { Account, Bell, type Todo } from "@/components/TopMenus";
import { Head } from "@/components/Table";
import { Usage } from "@/components/Usage";
import { Knowledge } from "@/components/Knowledge";
import { withConnected } from "@/data/connected";
import { openMachines } from "@/data/openMachines";
import { seedAgents, seedLedger, seedTasks } from "@/data/seed";
import { askForBid, readCard, tellAwarded } from "@/lib/agentLink";
import * as mesh from "@/lib/mesh";
import { SANDBOX } from "@/lib/pi";
import { checkReadiness, type AutoPick } from "@/lib/settle";
import { loadSettings, NEW_JOB, overLimit, promised, saveSettings, startOfDay, type Settings } from "@/lib/settings";
import { changeColours, useTheme } from "@/lib/theme";
import { startAuto, type Action } from "@/lib/sharedMesh";
import { loadDemo, saveDemo, type Demo } from "@/lib/storage";
import * as simulate from "@/lib/simulate";
import { guidedExample, withBidders } from "@/lib/example";
import { hasRoom } from "@/lib/hasRoom";
import { doingNow, lastSaid, happenings, jobRow, roomNeeds, type JobRow, type Said } from "@/lib/jobs";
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
  /** Came here to add a robot, so that part is open already */
  const [adding, setAdding] = useState(false);
  /** Counts presses of "Add a robot or agent" at the top: each one opens the form and goes to it */
  const [toForm, setToForm] = useState(0);
  useEffect(() => { if (route.view !== "robots") { setAdding(false); setToForm(0); } }, [route.view]);
  useEffect(() => {
    const form = toForm ? document.getElementById("add-robot") : null;
    form?.scrollIntoView({ block: "start" });
    form?.querySelector("input")?.focus({ preventScroll: true });
  }, [toForm]);
  const [settings, setSettings] = useState(loadSettings);
  useEffect(() => saveSettings(settings), [settings]);
  const theme = useTheme(settings.theme);
  const [selectedId, setSelectedId] = useState(NEW_JOB.requester);
  const [capabilityFilter, setCapabilityFilter] = useState("");
  const [operator, setOperator] = useState<Operator | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [service, setService] = useState<"checking" | "ready" | "nokey" | "down">("checking");

  const [sharing, setSharing] = useState(false);
  /** Real Pi payments are on. During the beta they are off, and settling is simulated. */
  const [live, setLive] = useState(false);
  /** This server has a relay for encrypted job rooms */
  const [rooms, setRooms] = useState(false);
  /** RoboMesh can pick robots, within its own limits */
  const [autoPick, setAutoPick] = useState<AutoPick | null>(null);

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
    if (result.ok) { setSharing(!!result.sharedMesh); setLive(!!result.paymentsLive); setRooms(!!result.encryptedRooms); setAutoPick(result.autoPick ?? null); }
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
    const on = tasks.filter((t) => t.status === "working" && hasRoom(t, agents, rooms));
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

  /** RoboMesh picks a robot for this job: turn it on, and answer it. */
  async function auto(taskId: string, step: "start" | "approve" | "decline" | "manual" | "safe") {
    const task = tasks.find((t) => t.id === taskId);
    if (!task?.shared) return;
    if (step === "start") return operator ? startPicking(task.shared) : signIn();
    const pick = held[task.shared.id]?.auto?.pick;
    if (step === "approve" && pick) {
      const over = overLimit(settings, pick.amount, tasks);
      if (over) return setNotice({ text: over });
      return void (await move(taskId, () => ({ action: "approve", agentId: pick.agentId, amount: pick.amount }), (t) => mesh.approvePick(t, pick)));
    }
    // The job itself changes here once the shared mesh says so.
    if (step === "decline" && pick) await shared.act(task, { action: "decline", agentId: pick.agentId });
    if (step === "manual" || step === "safe") await shared.act(task, { action: step });
  }
  async function startPicking(at: NonNullable<Task["shared"]>, minutes?: number) {
    if (!operator) return;
    const result = await startAuto(at, operator.accessToken, minutes);
    if (result.ok) shared.show(result.task);
    else setNotice({ text: `RoboMesh could not start choosing: ${result.error}` });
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
  const withRoom = tasks.filter((t) => hasRoom(t, agents, rooms));
  const asks = withRoom.filter((t) => t.status === "working" && roomAsks[t.id]);
  const yours = rows.filter((r) => r.group === "yours");
  const counts = { jobs: yours.length, messages: asks.length };
  const todos: Todo[] = [
    ...asks.map((t) => ({ key: `room-${t.id}`, title: t.title, text: roomAsks[t.id]!, href: link("messages", t.id), icon: "messages" as const })),
    ...yours.map((r) => ({ key: r.task.id, title: r.task.title, text: r.text, href: link("jobs", r.task.id), icon: "jobs" as const })),
  ];
  const inside: Partial<Record<"jobs" | "robots" | "messages", Inside[]>> = {
    jobs: rows.filter((r) => r.group !== "done").slice(0, 5).map((r) => ({ id: r.task.id, label: r.task.title, dot: r.group === "yours" ? "hot" : "on" })),
    robots: agents.filter((a) => a.status === "working").slice(0, 5).map((a) => ({ id: a.id, label: a.name, dot: "hot" })),
    messages: withRoom.filter((t) => t.status === "working").slice(0, 5).map((t) => ({ id: t.id, label: t.title, dot: roomAsks[t.id] ? "hot" : "on" })),
  };
  /** Post a job with what is in Settings, and watch it on the map. */
  function send(title: string, amount: number, from: Agent, skill: string, picking: { minutes?: number } | null) {
    const task = mesh.openTask(title, amount, from, skill, agents);
    change((d) => ({ ...d, tasks: [task, ...d.tasks] }));
    void shared.publish(task).then((at) => { if (at && picking) void startPicking(at, picking.minutes); });
    return task;
  }
  function sendQuick(title: string) {
    const over = overLimit(settings, NEW_JOB.offer, tasks);
    const from = agents.find((a) => a.id === NEW_JOB.requester && a.status !== "offline") ?? agents.find((a) => a.status !== "offline");
    if (over || !from) return setNotice({ text: over ?? "Switch on a robot first, so there is someone to ask for." });
    if (!mesh.matching(agents, from.id, "").length) return setNotice({ text: "Add another robot first, so there is someone to ask." });
    send(title, NEW_JOB.offer, from, "", null);
    go("map");
  }
  /** The next step of a job, when it takes only one press. */
  function quick({ task: t }: JobRow): Quick | null {
    const there = t.shared && held[t.shared.id];
    if (there?.auto?.pick && mesh.isOpen(t)) return { label: `Approve ${there.auto.pick.name}, ${there.auto.pick.amount.toFixed(2)} Pi`, run: () => void auto(t.id, "approve") };
    if (there?.auto && !there.auto.stopped) return there.auto.stalled ? { label: "See what happened", run: () => go("jobs", t.id) } : null;
    if (mesh.isOpen(t)) {
      if (t.waiting?.length) return null;
      const best = t.bids.filter((b) => b.active).sort((a, b) => a.amount - b.amount)[0];
      return best ? { label: `Choose ${nameOf(best.agentId)}, ${best.amount.toFixed(2)} Pi`, run: () => void award(t.id, best.agentId) }
        : { label: "Ask again", run: () => void move(t.id, () => ({ action: "ask", fresh: true }), (x, all) => mesh.askAgain(x, all)) };
    }
    const worker = workerOf(t);
    if (t.status === "working" && worker && !mesh.isLive(worker) && !teamwork.partOpen(t) && worker.status !== "offline") return { label: `Ask ${worker.name} for its report`, run: () => void runSimulated(t.id, "report") };
    if (t.status === "verified") return { label: "Check the work", run: () => go("jobs", t.id) };
    return null;
  }
  function practise() {
    const task = guidedExample();
    change((d) => ({ ...d, agents: withBidders(d.agents), tasks: [task, ...d.tasks.filter((x) => x.id !== task.id)] }));
    go("map");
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
    setSelectedId(NEW_JOB.requester);
    setCapabilityFilter("");
    setNotice(null);
    setMenu(false);
    go("map");
  }

  function download() {
    const jobs = tasks.map(({ shared: at, ...t }) => ({ ...t, sharedId: at?.id })); // never the keys
    const file = new Blob([JSON.stringify({ savedAt: new Date().toISOString(), jobs, history: ledger, settings }, null, 2)], { type: "application/json" });
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: `robomesh-${new Date().toISOString().slice(0, 10)}.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }
  const phone = usePhone();
  /** An event has a panel of its own, so the side bar starts narrow there. Opening it then is not kept. */
  const [wideHere, setWideHere] = useState(false);
  const changeSettings = (part: Partial<Settings>) => {
    const apply = () => setSettings((s) => ({ ...s, ...part }));
    if ("theme" in part) changeColours(apply); else apply();
    if ("paused" in part || "perJob" in part) setNotice(null); // it may say that these stopped something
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
  const robotOnMap = view === "map" ? agents.find((a) => a.id === id) : undefined;
  const event = view === "activity" && id ? events.find((h) => h.id === id) : undefined;
  const narrow = !phone && (event ? !wideHere : settings.narrow);
  const missing = <p className="empty">This is not here any more. It may have been removed, or belong to another browser.</p>;
  const roomsOff = service === "checking" ? "Checking whether encrypted rooms are on." : "Encrypted rooms are not switched on for this server yet. Jobs work without them.";

  function screen() {
    switch (view) {
      case "new": return (
        <>
          <Head title="New job" back={{ href: link("jobs"), label: "Jobs" }} />
          <TaskForm
            agents={agents}
            requester={selected}
            onRequester={setSelectedId}
            need={capabilityFilter}
            onNeed={setCapabilityFilter}
            blocked={settings.paused ? "New work is paused. Turn it back on in Settings." : blocked}
            offer={NEW_JOB.offer}
            overLimit={(price) => overLimit(settings, price, tasks)}
            shared={sharing && online}
            auto={autoPick?.ready && sharing && online ? { signedIn: !!operator, busy: authBusy || !!payment, onSignIn: () => void signIn() } : null}
            onSubmit={(title, amount, picking) => {
              go("jobs", send(title, amount, selected, need, picking).id);
            }}
          />
        </>
      );
      case "robots": {
        if (id) return robot ? (
          <RobotPage robot={robot} now={doingNow(robot, tasks, said)} jobs={rows.filter((r) => r.robot?.id === robot.id)}
            onSkill={(skill) => jobFor(robot.id, skill)} onHelp={() => helpFor(robot.id)}
            onPower={robot.endpoint || robot.shared ? undefined : (on) => setPower(robot.id, on)}
            onRemove={robot.endpoint || robot.repo ? () => { removeAgent(robot.id); go("robots"); } : undefined} />
        ) : <><Head title="Robot" back={{ href: link("robots"), label: "Robots and agents" }} />{missing}</>;
        return (
          <>
            <Head title="Robots and agents">
              <div className="head-acts">
                <a className="btn" href={link("map")}><Icon name="map" />See them on the map</a>
                <button type="button" className="btn primary" onClick={() => setToForm((n) => n + 1)}><Icon name="plus" />Add a robot or agent</button>
              </div>
            </Head>
            {adding ? <div className="body-pad" id="add-robot"><AddAgent key={`now${toForm}`} open agents={agents} onAdd={addAgent} /></div> : null}
            <RobotTable agents={agents} now={(a) => doingNow(a, tasks, said)} />
            <div className="body-pad" id={adding ? undefined : "add-robot"}>
              {adding ? null : <AddAgent key={toForm} open={toForm > 0} agents={agents} onAdd={addAgent} />}
              {sharing ? <ClaimAgent operator={operator} onSignIn={() => void signIn()} busy={authBusy || !!payment} /> : null}
            </div>
          </>
        );
      }
      case "map": return (
        <Home name={operator?.username} agents={agents} tasks={tasks} now={(a) => doingNow(a, tasks, said)} onPractise={practise} onNew={() => go("new")} onConnect={connect} onPost={helpFor}>
        <LiveMap theme={theme} agents={agents} tasks={tasks} rows={rows} events={events} openId={robotOnMap?.id ?? null}
          onOpen={(open) => go("map", open ?? undefined)} now={(a) => doingNow(a, tasks, said)} quick={quick} onPower={setPower} onRemove={removeAgent} onPost={helpFor} />
        </Home>
      );
      case "messages": return id ? (
        <>
          <Head title={job?.title ?? "Messages"} back={{ href: link("messages"), label: "Messages" }}>
            {job ? <a className="btn" href={link("jobs", job.id)}>Open the job</a> : null}
          </Head>
          <div className="body-pad">
            {!job ? missing : !hasRoom(job, agents, rooms) ? <p className="empty">{rooms ? "This job has no encrypted room." : roomsOff}</p>
              : <Suspense fallback={<p className="hint">Opening the encrypted room…</p>}><RoomPanel key={job.id} task={job} /></Suspense>}
          </div>
        </>
      ) : (
        <>
          <Head title="Messages" />
          {withRoom.length ? <Suspense fallback={<p className="empty">Opening your rooms…</p>}><Messages tasks={withRoom} /></Suspense>
            : <p className="empty">{rooms ? "No rooms yet. When you choose a connected robot that signs its work, an encrypted room opens for the job." : roomsOff} Choose a simulated robot to try a practice room.</p>}
          <p className="foot">With connected robots, only you and the robots on a job can read its messages. RoboMesh cannot. Rooms with simulated robots are practice: nothing in them is sent.</p>
        </>
      );
      case "activity": {
        const its = event && tasks.find((t) => t.id === event.taskId), row = event && rows.find((r) => r.task.id === event.taskId);
        if (id) return event && its && row ? <ActivityDetail event={event} items={events} task={its} row={row} agents={agents} ledger={ledger} />
          : <><Head title="Activity" back={{ href: link("activity"), label: "Activity" }} />{missing}</>;
        return <ActivityPage items={events} tasks={tasks} agents={agents}
          busy={agents.flatMap((agent) => { const now = agent.status === "working" ? doingNow(agent, tasks, said) : null; return now ? [{ agent, now }] : []; })} />;
      }
      case "knowledge": return (
        <Knowledge real={{ places: shared.places, observations: shared.observations, learning: shared.learning }} simulated={simulated} agents={agents} onPractise={practise} />
      );
      case "payments": return (
        <>
          <Head title="Payments" />
          <div className="body-pad">
            <p className="hint">
              {service === "down" ? "The payment service is not answering right now. "
                : !live ? "Live Pi payments are off during the beta. Settling is simulated and no Pi moves."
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
          <SettingsPage settings={settings} onChange={changeSettings} operator={operator} busy={authBusy || !!payment} autoPick={autoPick} at={id}
            onSignIn={() => void signIn()} onSignOut={() => setOperator(null)} onDownload={download} onRestart={restart} />
        </>
      );
      default: return id ? (
        <>
          <Head title={job?.title ?? "Job"} back={{ href: link("jobs"), label: "Jobs" }}>{job ? <strong className="price">{job.amount.toFixed(2)} Pi</strong> : null}</Head>
          {job && job.status !== "cancelled" ? <JobStage key={`stage-${job.id}`} theme={theme} task={job} agents={agents} onOpen={(open) => go("robots", open)} /> : null}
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
                autoReady={!!autoPick?.ready}
                onAuto={(taskId, step) => void auto(taskId, step)}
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
  function connect() { setAdding(true); go("robots"); }
  function helpFor(agentId: string) { setSelectedId(agentId); go("new"); }
  /** A new job that needs a skill this robot has. A robot never does its own job, so another one asks. */
  function jobFor(agentId: string, skill: string) {
    const others = agents.filter((a) => a.id !== agentId && a.status !== "offline");
    const from = others.find((a) => a.id === NEW_JOB.requester) ?? others[0];
    if (!from) return setNotice({ text: "Switch on another robot first, so there is someone to ask for." });
    setSelectedId(from.id);
    setCapabilityFilter(skill);
    go("new");
  }

  const connections: [string, string, boolean][] = [
    ["Shared mesh", !online || service === "down" ? "No connection" : service === "checking" ? "Checking" : sharing ? "Connected" : "This browser only", sharing && online && service !== "down"],
    ["Encrypted rooms", rooms ? "On" : service === "checking" ? "Checking" : "Off", rooms],
    ["Automatic picking", autoPick?.ready ? "On" : service === "checking" ? "Checking" : "Off", !!autoPick?.ready],
    ["Pi payments", live ? "Live" : "Practice only", live],
  ];

  return (
    <div className={`app${menu ? " menu-open" : ""}`}>
      <div className="top">
        <header className="app-bar">
          <a href="/" aria-label="RoboMesh home"><Logo /></a>
            {!live && service !== "checking" ? <span className="practice" title="Real payments are off during the beta.">Practice mode<span>, no real Pi moves</span></span> : null}
          <div className="app-actions">
            <BetaBar />
            {SANDBOX ? <span className="state">Pi test network</span> : null}
            <Bell todos={todos} paused={settings.paused} />
            <Account operator={operator} busy={authBusy || !!payment} theme={settings.theme} today={promised(tasks, startOfDay())} connections={connections}
              onTheme={(next) => changeSettings({ theme: next })} onSignIn={() => void signIn()} onSignOut={() => setOperator(null)} />
          </div>
        </header>
        {!online ? (
          <p className="offline" role="status">You are offline. You can keep negotiating, and settle when you reconnect.</p>
        ) : null}
      </div>

      <div role="status" className="toasts">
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

      <div className={`board${event ? " two" : ""}${narrow ? " narrow" : ""}`}>
        <Sidebar view={view} id={id} counts={counts} inside={inside} small={narrow} onGo={() => setMenu(false)} />
        <SideToggle small={narrow} onToggle={() => (event ? setWideHere(narrow) : changeSettings({ narrow: !narrow }))} />
        {event ? <ActivitySide event={event} items={events} tasks={tasks} /> : null}
        <main className={view === "map" ? "" : "panel"} key={view === "map" ? view : `${view}/${id ?? ""}`}>{screen()}</main>
        {view === "new" || (view === "messages" && id) ? null : <Command tasks={tasks} agents={agents} offer={NEW_JOB.offer} shared={sharing && online} onPost={sendQuick} />}
      </div>

      <PhoneTabs view={view} counts={counts} open={menu} onMore={() => setMenu(!menu)} onGo={() => setMenu(false)} />
    </div>
  );
}
