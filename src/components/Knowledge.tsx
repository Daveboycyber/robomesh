import { useState, type ReactNode } from "react";
import { ago } from "@/lib/ago";
import { link } from "@/lib/route";
import { skillName } from "@/lib/skills";
import type { Shared } from "@/lib/teamwork";
import type { Agent } from "@/types";
import { Icon, type IconName } from "./Icon";
import { RobotPic } from "./RobotPic";
import { Filters, Head } from "./Table";

type Show = "all" | "places" | "findings" | "reports";
interface Props {
  /** From real agents on the shared mesh */
  real: Shared;
  /** From simulated robots, in this browser only */
  simulated: Shared;
  agents: Agent[];
  onPractise: () => void;
}

/** Of each kind, before "Show all" */
const FEW = 6;
const ABOUT: { id: Exclude<Show, "all">; title: string; icon: IconName; about: string; when: string }[] = [
  { id: "places", title: "Places", icon: "map", about: "Where robots have worked, for others to find.", when: "A robot shares where it is working once it gets a job." },
  { id: "findings", title: "Findings", icon: "search", about: "What robots noticed on the way.", when: "A robot shares what it noticed, such as a clear path or a closed door." },
  { id: "reports", title: "Reports to learn from", icon: "knowledge", about: "Finished work, kept as examples.", when: "A robot's report is kept here when it finishes a job." },
];

/** Real ones and simulated ones together, newest first. */
const merge = <T extends { at: number }>(real: T[], simulated: T[]) =>
  [...real.map((x) => ({ ...x, sim: false })), ...simulated.map((x) => ({ ...x, sim: true }))].sort((a, b) => b.at - a.at);

const Tone = ({ icon, children }: { icon: IconName; children?: ReactNode }) => <span className="tone"><i><Icon name={icon} /></i>{children}</span>;
const Sim = ({ sim }: { sim: boolean }) => (sim ? <span className="badge sim" title="From a simulated robot, in this browser only">Simulated</span> : <span />);

function Source({ agent, at }: { agent?: Agent; at: number }) {
  return (
    <div className="source">
      {agent ? <RobotPic agent={agent} size={34} /> : null}
      <span>{agent ? <a href={link("robots", agent.id)}>{agent.name}</a> : "A robot that has left"}, <time dateTime={new Date(at).toISOString()} title={new Date(at).toLocaleString()}>{ago(at)}</time></span>
    </div>
  );
}

/** What robots have told each other: places, findings, and reports kept as examples. */
export function Knowledge({ real, simulated, agents, onPractise }: Props) {
  const [show, setShow] = useState<Show>("all");
  const [words, setWords] = useState("");
  const [open, setOpen] = useState<Show[]>([]);
  const all = {
    places: merge(real.places, simulated.places),
    findings: merge(real.observations, simulated.observations),
    reports: merge(real.learning, simulated.learning),
  };
  const total = all.places.length + all.findings.length + all.reports.length;
  const by = (id: string) => agents.find((a) => a.id === id);
  const placeOf = (id?: string | null) => (id ? all.places.find((p) => p.id === id)?.name : undefined);
  const q = words.trim().toLowerCase();
  const has = (...text: (string | null | undefined)[]) => text.join(" ").toLowerCase().includes(q);
  const found = {
    places: all.places.filter((p) => has(p.name, by(p.publishedBy)?.name)),
    findings: all.findings.filter((o) => has(o.text, placeOf(o.placeId), by(o.publishedBy)?.name)),
    reports: all.reports.filter((s) => has(s.title, s.summary, s.telemetry, s.needs && skillName(s.needs), by(s.agentId)?.name)),
  };

  if (!total) return (
    <>
      <Head title="Shared knowledge" />
      <div className="body-pad know-start">
        <p><strong>Nothing shared yet</strong>When one robot learns something on a job, every robot on the mesh can use it.</p>
        <button type="button" className="btn" onClick={onPractise}>Try an example job</button>
        <a className="btn primary" href={link("new")}><Icon name="plus" />New job</a>
      </div>
      <ul className="know-none">
        {ABOUT.map((k) => <li key={k.id}><Tone icon={k.icon}>{k.title}</Tone><p>{k.when}</p></li>)}
      </ul>
    </>
  );

  const list = (id: Exclude<Show, "all">) => {
    const most = open.includes(id) || show === id ? Infinity : FEW;
    if (id === "places") return (
      <ul className="spots">
        {found.places.slice(0, most).map((p) => (
          <li key={p.id}>
            <header><Tone icon="map"><h3>{p.name}</h3></Tone><Sim sim={p.sim} /></header>
            <code>x {p.x}, y {p.y}{p.theta != null ? `, facing ${p.theta.toFixed(2)} rad` : ""}</code>
            <Source agent={by(p.publishedBy)} at={p.at} />
          </li>
        ))}
      </ul>
    );
    if (id === "findings") return (
      <ul className="learned">
        {found.findings.slice(0, most).map((o) => (
          <li key={o.id}>
            <Tone icon="search" /><strong>{o.text}</strong><Sim sim={o.sim} />
            {o.placeId ? <p>At {placeOf(o.placeId) ?? "a place no longer shared"}</p> : null}
            <Source agent={by(o.publishedBy)} at={o.at} />
          </li>
        ))}
      </ul>
    );
    return (
      <ul className="learned">
        {found.reports.slice(0, most).map((s) => (
          <li key={s.id}>
            <Tone icon="knowledge" /><strong>{s.title}</strong><Sim sim={s.sim} />
            <p>{s.summary}</p>
            {s.telemetry || s.needs ? <p>{[s.needs && `Skill: ${skillName(s.needs)}`, s.telemetry].filter(Boolean).join(", ")}</p> : null}
            <Source agent={by(s.agentId)} at={s.at} />
          </li>
        ))}
      </ul>
    );
  };
  const shown = ABOUT.filter((k) => (show === "all" || show === k.id) && found[k.id].length);
  return (
    <>
      <Head title="Shared knowledge"><a className="btn" href={link("map")}><Icon name="map" />Live map</a></Head>
      <Filters placeholder="Search what robots know" words={words} onWords={setWords} value={show} onChange={setShow} filters={[
        { id: "all", label: "All", count: total },
        { id: "places", label: "Places", count: all.places.length },
        { id: "findings", label: "Findings", count: all.findings.length },
        { id: "reports", label: "Reports", count: all.reports.length },
      ]} />
      {shown.map((k) => (
        <section key={k.id} className="know" aria-labelledby={`know-${k.id}`}>
          <header><h2 id={`know-${k.id}`}>{k.title}</h2><p>{k.about}</p></header>
          {list(k.id)}
          {show === "all" && !open.includes(k.id) && found[k.id].length > FEW
            ? <button type="button" className="btn small" onClick={() => setOpen((o) => [...o, k.id])}>Show all {found[k.id].length}</button> : null}
        </section>
      ))}
      {shown.length ? null : <p className="empty" role="status">{q ? `Nothing matches “${words.trim()}”.` : ABOUT.find((k) => k.id === show)?.when}</p>}
    </>
  );
}
