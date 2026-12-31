import { useState } from "react";
import { ago } from "@/lib/ago";
import type { Doing } from "@/lib/jobs";
import { isLive } from "@/lib/mesh";
import { link } from "@/lib/route";
import { skillName } from "@/lib/skills";
import type { Agent } from "@/types";
import { Badges, Kind } from "./Badges";
import type { Option } from "./Dropdown";
import { RobotPic } from "./RobotPic";
import { Filters } from "./Table";

type Show = "all" | "live" | "free" | "busy" | "off";
const DOING: Record<Agent["status"], string> = { idle: "Free", negotiating: "Naming a price", working: "On a job", offline: "Switched off" };
export const doing = (a: Agent) => (a.shared && a.status === "offline" ? "Not connected" : DOING[a.status]);
export const DOT: Record<Agent["status"], "on" | "hot" | "off"> = { idle: "on", negotiating: "hot", working: "hot", offline: "off" };
const IN: Record<Show, (a: Agent) => boolean> = {
  all: () => true, live: isLive, free: (a) => a.status === "idle", busy: (a) => a.status === "working" || a.status === "negotiating", off: (a) => a.status === "offline",
};

/** Robots as choices in a dropdown: the connected ones first, and what each is doing. */
export const robotChoices = (agents: Agent[], anyState = false): Option[] =>
  [...agents].sort((a, b) => Number(isLive(b)) - Number(isLive(a))).map((a) => ({
    value: a.id, label: a.name, note: a.role, picture: <RobotPic agent={a} size={44} />, group: isLive(a) ? "Connected" : "Simulated",
    side: { text: doing(a), dot: DOT[a.status] }, off: !anyState && a.status === "offline",
  }));

type Now = (agent: Agent) => Doing | null;
const Said = ({ now }: { now: Doing }) => <small>{now.text}{now.at ? `, ${ago(now.at)}` : ""}</small>;
/** On a job, but not one of this operator's */
const elsewhere = (a: Agent, now: Doing | null) => !now && a.status === "working";

export function RobotTable({ agents, now: nowOf }: { agents: Agent[]; now: Now }) {
  const [show, setShow] = useState<Show>("all");
  const [words, setWords] = useState("");
  const count = (s: Show) => agents.filter(IN[s]).length;
  const q = words.trim().toLowerCase();
  const shown = agents.filter((a) => IN[show](a) && `${a.name} ${a.role} ${a.maker} ${a.capabilities.map(skillName).join(" ")}`.toLowerCase().includes(q));
  return (
    <>
      <Filters placeholder="Filter by name or skill" words={words} onWords={setWords} value={show} onChange={setShow} filters={[
        { id: "all", label: "All", count: agents.length },
        { id: "free", label: "Free", count: count("free"), dot: "on" },
        { id: "busy", label: "Busy", count: count("busy"), dot: "hot" },
        { id: "off", label: "Off", count: count("off"), dot: "off" },
        { id: "live", label: "Connected", count: count("live") },
      ]} />
      <table>
        <thead><tr><th>Name</th><th className="wide-only">Can do</th><th>Doing now</th><th className="num wide-only">Record</th></tr></thead>
        <tbody>
          {shown.map((a) => {
            const now = nowOf(a);
            return (
            <tr key={a.id}>
              <td className="main"><div><RobotPic agent={a} size={48} /><span><a href={link("robots", a.id)}>{a.name}</a><small>{a.role} <Kind agent={a} /></small></span></div></td>
              <td className="wide-only">{a.capabilities.map(skillName).join(", ")}</td>
              <td className="now"><div><i className={`dot ${DOT[a.status]}`} /><span>{now ? <><a href={link("jobs", now.task.id)}>{now.task.title}</a><Said now={now} /></> : <>{doing(a)}{elsewhere(a, now) ? <small>For another operator</small> : null}</>}</span></div></td>
              <td className="num wide-only">{a.record ? (a.record.score == null ? "New" : `${a.record.score} / 100`) : a.reputation != null ? `${a.reputation.toFixed(1)} / 5` : "New"}</td>
            </tr>
            );
          })}
        </tbody>
      </table>
      <p className="foot">{shown.length ? <>Showing <b>{shown.length}</b> of <b>{agents.length}</b> robots and agents</> : "Nothing matches. Clear the filter to see them all."}</p>
    </>
  );
}

/** One robot: what it is, what it is doing now, and its jobs. */
export function RobotFacts({ agent: a, now }: { agent: Agent; now: Doing | null }) {
  return (
    <div className="robot-facts">
      <RobotPic agent={a} size={150} />
      <dl>
        <div><dt>State</dt><dd><i className={`dot ${DOT[a.status]}`} />{doing(a)}</dd></div>
        {now ? <div className="now"><dt>Doing now</dt><dd><a href={link("jobs", now.task.id)}>{now.task.title}</a><Said now={now} /></dd></div> : null}
        <div><dt>Role</dt><dd>{a.role}</dd></div>
        <div><dt>Made by</dt><dd>{a.maker}</dd></div>
        <div><dt>Can do</dt><dd>{a.capabilities.map(skillName).join(", ")}</dd></div>
        <div><dt>Type</dt><dd><Kind agent={a} /></dd></div>
        {a.record ? <div><dt>Checked</dt><dd>{a.record.signed || a.record.ownerVerified || a.record.makerVerified ? <Badges record={a.record} /> : "Nothing yet"}</dd></div> : null}
        {a.record ? <div><dt>Paid jobs</dt><dd>{a.record.jobs}</dd></div> : null}
      </dl>
    </div>
  );
}
