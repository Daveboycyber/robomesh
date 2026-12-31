import { useEffect, useRef, useState } from "react";
import { repoUrl } from "@/data/openMachines";
import { TRY } from "@/data/connected";
import { ago } from "@/lib/ago";
import type { Doing, Happening, JobRow } from "@/lib/jobs";
import { taskLinks } from "@/lib/links";
import { isOpen } from "@/lib/mesh";
import { link } from "@/lib/route";
import { skillName } from "@/lib/skills";
import { FLOOR } from "@/lib/theme";
import type { Agent, Task } from "@/types";
import { Kind } from "./Badges";
import { Icon } from "./Icon";
import { MeshMap } from "./MeshMap";
import { Progress } from "./Progress";
import { RobotPic } from "./RobotPic";
import { doing } from "./RobotTable";

/** The next thing an operator can do about a job without leaving the map. */
export interface Quick { label: string; run: () => void }

interface LiveMapProps {
  theme: "light" | "dark";
  agents: Agent[];
  tasks: Task[];
  rows: JobRow[];
  events: Happening[];
  /** The robot whose card is open, from the address */
  openId: string | null;
  onOpen: (id: string | null) => void;
  now: (agent: Agent) => Doing | null;
  quick: (row: JobRow) => Quick | null;
  onPower: (id: string, online: boolean) => void;
  onRemove: (id: string) => void;
  /** Start a job that this robot needs help with */
  onPost: (id: string) => void;
}

const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const FRESH_MS = 90_000;

/** The robots at work, what is happening, and the jobs, all in one picture. */
export function LiveMap({ theme, agents, tasks, rows, events, openId, onOpen, now, quick, onPower, onRemove, onPost }: LiveMapProps) {
  const box = useRef<HTMLDivElement>(null), panel = useRef<HTMLElement>(null);
  const [side, setSide] = useState(0);
  const [follow, setFollow] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const chosen = agents.find((a) => a.id === openId);
  const live = rows.filter((r) => r.group !== "done").sort((a, b) => Number(b.group === "yours") - Number(a.group === "yours"));
  const working = agents.filter((a) => a.status === "working").length, free = agents.filter((a) => a.status === "idle").length;
  const yours = live.filter((r) => r.group === "yours").length;
  const robotFor = (t: Task) => agents.find((a) => a.id === t.awardedTo) ?? agents.find((a) => a.id === t.requesterId || a.name === t.requester);

  // The camera leaves room for the panel, when it lies over the map
  useEffect(() => {
    const fit = () => {
      const p = panel.current;
      setSide(!p || !box.current || getComputedStyle(p).position !== "absolute" ? 0 : box.current.clientWidth - p.offsetLeft);
    };
    fit();
    const watch = new ResizeObserver(fit);
    if (box.current) watch.observe(box.current);
    return () => watch.disconnect();
  }, [hidden]);

  /** What a robot has to say, over its head: its price, or what it is doing. */
  function tag(a: Agent) {
    if (a.status === "idle" || a.status === "offline") return null;
    const bid = a.status === "negotiating" ? tasks.filter(isOpen).flatMap((t) => t.bids).find((b) => b.active && b.agentId === a.id) : undefined;
    const said = a.status === "working" ? now(a)?.text : undefined;
    const text = bid ? `${bid.amount.toFixed(2)} Pi` : said && said.length < 30 ? said : doing(a);
    return <span key={text} className={`spot-tag ${a.status}`}>{text}</span>;
  }

  return (
    <div className={`live${hidden ? " alone" : ""}`} ref={box}>
      <MeshMap floor={FLOOR[theme]} agents={agents} links={taskLinks(agents, tasks)} selectedId={openId} onSelect={(id) => { setFollow(null); setHidden(false); onOpen(id === openId ? null : id); }}
        dimmed={(a) => a.status === "offline"} tag={tag} focus={chosen?.id ?? follow} side={side} controls />

      <div className="live-head">
        <p><i className="dot on" /><b>{many(working, "robot")}</b> working, <b>{free}</b> free{yours ? <>, <a href={link("jobs")}><b>{many(yours, "job")}</b> {yours === 1 ? "needs" : "need"} you</a></> : null}</p>
        <ul className="key" aria-label="What the lines show">
          <li><i className="k-bid" />Named a price</li>
          <li><i className="k-won" />Doing a job</li>
        </ul>
      </div>

      <ol className="ticker" aria-label="Just now" aria-live="polite">
        {events.filter((h) => Date.now() - h.at < FRESH_MS).slice(0, 3).map((h) => (
          <li key={h.id}><a href={link("jobs", h.taskId)}>{h.message}</a><small>{h.title}</small></li>
        ))}
      </ol>

      <button type="button" className="panel-tab" aria-expanded={!hidden} aria-controls="live-panel" onClick={() => setHidden(!hidden)}>
        <Icon name={hidden ? "jobs" : "close"} /><span>{hidden ? "Show jobs" : "Hide"}</span>
      </button>
      <aside className="live-panel" id="live-panel" ref={panel} aria-label={chosen ? chosen.name : "Jobs now"} inert={hidden}>
        {chosen ? (
          <div className="robot-card" key={chosen.id}>
            <button type="button" className="back" onClick={() => onOpen(null)}><Icon name="back" />All jobs</button>
            <RobotPic agent={chosen} size={150} />
            <h2>{chosen.name}</h2>
            <p className="soft">{chosen.role}, made by {chosen.maker} <Kind agent={chosen} /></p>
            <dl>
              <div><dt>Now</dt><dd>{now(chosen) ? <a href={link("jobs", now(chosen)!.task.id)}>{now(chosen)!.text}</a> : doing(chosen)}</dd></div>
              <div><dt>Can do</dt><dd>{chosen.capabilities.map(skillName).join(", ")}</dd></div>
              {TRY[chosen.id] ? <div><dt>Try</dt><dd>“{TRY[chosen.id]}”. It bids when the job names a place it knows.</dd></div> : null}
            </dl>
            <button type="button" className="btn primary wide" disabled={chosen.status === "offline"} onClick={() => onPost(chosen.id)}>Get help for {chosen.name}</button>
            <div className="card-links">
              <a href={link("robots", chosen.id)}>Its page</a>
              {chosen.repo ? <a href={repoUrl(chosen.repo)} target="_blank" rel="noreferrer">GitHub</a> : null}
              {chosen.endpoint || chosen.shared ? <span>{chosen.status === "offline" ? "Not connected right now" : "Connected, live"}</span>
                : <button type="button" onClick={() => onPower(chosen.id, chosen.status === "offline")}>{chosen.status === "offline" ? "Switch on" : "Switch off"}</button>}
              {chosen.endpoint || chosen.repo ? <button type="button" onClick={() => { onRemove(chosen.id); onOpen(null); }}>Remove</button> : null}
            </div>
          </div>
        ) : (
          <div key="jobs">
            <div className="live-title"><h2>Jobs now</h2><a href={link("new")}><Icon name="plus" />New job</a></div>
            <ul className="missions">
              {live.slice(0, 6).map((r, i) => {
                const act = quick(r), robot = robotFor(r.task), last = r.task.history.at(-1);
                return (
                  <li key={r.task.id} className={r.group} style={{ "--i": i } as React.CSSProperties} onPointerEnter={() => setFollow(robot?.id ?? null)} onPointerLeave={() => setFollow(null)}>
                    <div className="mission-top">
                      {robot ? <RobotPic agent={robot} size={46} /> : null}
                      <p><a href={link("jobs", r.task.id)}>{r.task.title}</a><small>{r.state}{last ? `, ${ago(last.at)}` : ""}</small></p>
                      <strong>{r.task.amount.toFixed(2)} Pi</strong>
                    </div>
                    <Progress task={r.task} />
                    {act ? <button type="button" className="btn small" onClick={act.run}>{act.label}</button> : <p className="hint">{r.text}</p>}
                  </li>
                );
              })}
            </ul>
            {live.length > 6 ? <a className="more" href={link("jobs")}>See all {live.length}</a> : null}
            {!live.length ? <p className="empty">No jobs right now. Type one below and watch the robots answer.</p> : null}
            <p className="live-note">Robots move here to show what they are doing. It is not their real position.</p>
          </div>
        )}
      </aside>
    </div>
  );
}

/** The robots on one job, at the top of its page. */
export function JobStage({ theme, task, agents, onOpen }: { theme: "light" | "dark"; task: Task; agents: Agent[]; onOpen: (id: string) => void }) {
  const asker = task.requesterId ?? agents.find((a) => a.name === task.requester)?.id;
  const on = new Set([asker, task.awardedTo, task.part?.agentId, ...(isOpen(task) ? [...task.bids.filter((b) => b.active).map((b) => b.agentId), ...(task.waiting ?? []).map((w) => w.agentId)] : [])]);
  // The one who asked stands in front, the others around the back
  const cast = agents.filter((a) => on.has(a.id)).slice(0, 7);
  const others = cast.filter((a) => a.id !== asker);
  const placed = cast.map((a) => {
    const i = others.indexOf(a);
    return i < 0 ? { ...a, x: others.length === 1 ? 20 : 50, y: 90 } : { ...a, x: others.length === 1 ? 80 : 10 + (80 * i) / Math.max(1, others.length - 1), y: others.length === 1 ? 90 : 20 };
  }).map((a) => ({ ...a, status: a.status === "offline" ? a.status : a.id === task.awardedTo && task.status === "working" ? "working" as const : "idle" as const }));
  if (placed.length < 2) return null;
  return (
    <div className="job-stage">
      <MeshMap floor={FLOOR[theme]} agents={placed} links={taskLinks(placed, [task])} selectedId={task.awardedTo ?? null} onSelect={onOpen} dimmed={(a) => a.status === "offline"}
        tag={(a) => {
          const bid = isOpen(task) ? task.bids.find((b) => b.active && b.agentId === a.id) : undefined;
          return bid ? <span key={bid.amount} className="spot-tag negotiating">{bid.amount.toFixed(2)} Pi</span> : a.id === asker ? <span className="spot-tag">Needs help</span> : null;
        }} />
    </div>
  );
}
