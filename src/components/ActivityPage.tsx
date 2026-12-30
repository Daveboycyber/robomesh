import { useState, type ReactNode } from "react";
import { ago } from "@/lib/ago";
import type { Doing, Happening, JobRow } from "@/lib/jobs";
import { link } from "@/lib/route";
import type { Agent, NegotiationEventType } from "@/types";
import { Icon, type IconName } from "./Icon";
import { RobotPic } from "./RobotPic";

const PAGE = 15;
/** What kind of thing happened, in a word */
const KIND: Record<NegotiationEventType, { text: string; hot?: boolean }> = {
  opened: { text: "Posted" }, bid: { text: "Price" }, counter: { text: "Price" }, revise: { text: "Price" }, award: { text: "Chosen", hot: true },
  done: { text: "Report", hot: true }, team: { text: "Team" }, pay: { text: "Payment", hot: true }, silent: { text: "No answer" }, offline: { text: "Connection" }, cancel: { text: "Cancelled" },
};
const PARTS = [["working", "Working now"], ["happened", "What happened"], ["finished", "Finished jobs"]] as const;

/** Everything going on: who is working, what happened, and what is over. */
export function ActivityPage({ busy, items, finished }: { busy: { agent: Agent; now: Doing }[]; items: Happening[]; finished: JobRow[] }) {
  const [many, setMany] = useState(PAGE);
  const lastOf = (r: JobRow) => r.task.history.at(-1)?.at ?? r.task.createdAt;
  return (
    <>
      <header className="page-head">
        <h1>Activity</h1>
        {/* Buttons: the address already says which screen this is */}
        <nav aria-label="On this page">{PARTS.map(([id, label]) => <button key={id} type="button" onClick={() => document.getElementById(id)?.scrollIntoView()}>{label}</button>)}</nav>
      </header>
      <Card id="working" title="Working now" empty={!busy.length && { icon: "robots", title: "No robot is working", text: "Robots show up here when you choose them for a job." }}>
        <thead><tr><th>Robot</th><th className="wide-only">Job</th><th>Latest</th><th className="wide-only num">When</th></tr></thead>
        <tbody>
          {busy.map(({ agent: a, now }) => (
            <tr key={a.id}>
              <td className="main"><div><RobotPic agent={a} size={40} /><span><a href={link("robots", a.id)}>{a.name}</a><small>{a.role}</small></span></div></td>
              <td className="wide-only over"><a href={link("jobs", now.task.id)}>{now.task.title}</a></td>
              <td>{now.text}<small className="phone-only">{now.task.title}</small></td>
              <td className="wide-only num soft">{now.at ? ago(now.at) : ""}</td>
            </tr>
          ))}
        </tbody>
      </Card>
      <Card id="happened" title="What happened" empty={!items.length && { icon: "activity", title: "Nothing yet", text: "Prices, reports and payments on your jobs show up here." }}
        foot={items.length > many ? <button type="button" className="btn small" onClick={() => setMany(many + PAGE)}>Show older</button> : null}>
        <thead><tr><th>Event</th><th className="wide-only">Job</th><th className="wide-only">Type</th><th className="num">When</th></tr></thead>
        <tbody>
          {items.slice(0, many).map((h) => (
            <tr key={`${h.taskId}-${h.id}`}>
              <td className="main"><div><span><a href={link("jobs", h.taskId)}>{h.message}</a><small className="phone-only">{h.title}</small></span></div></td>
              <td className="wide-only soft">{h.title}</td>
              <td className="wide-only"><span className={`pill${KIND[h.type].hot ? " hot" : ""}`}>{KIND[h.type].text}</span></td>
              <td className="num soft"><time dateTime={new Date(h.at).toISOString()}>{ago(h.at)}</time></td>
            </tr>
          ))}
        </tbody>
      </Card>
      <Card id="finished" title="Finished jobs" empty={!finished.length && { icon: "jobs", title: "No finished jobs", text: "Jobs that are paid, refunded or cancelled show up here." }}>
        <thead><tr><th>Job</th><th className="wide-only">Robot</th><th>Ended as</th><th className="wide-only num">Price</th><th className="num">When</th></tr></thead>
        <tbody>
          {finished.map((r) => (
            <tr key={r.task.id}>
              <td className="main"><div><span><a href={link("jobs", r.task.id)}>{r.task.title}</a></span></div></td>
              <td className="wide-only soft">{r.robot?.name ?? "None"}</td>
              <td><span className={`pill${r.state === "Paid" ? " hot" : ""}`}>{r.state}</span></td>
              <td className="wide-only num">{r.task.amount.toFixed(2)} Pi</td>
              <td className="num soft">{ago(lastOf(r))}</td>
            </tr>
          ))}
        </tbody>
      </Card>
    </>
  );
}

function Card({ id, title, empty, foot, children }: { id: string; title: string; empty: false | { icon: IconName; title: string; text: string }; foot?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel card" id={id} aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{title}</h2>
      {empty ? <div className="blank"><i><Icon name={empty.icon} /></i><h3>{empty.title}</h3><p>{empty.text}</p></div> : <table>{children}</table>}
      {!empty && foot ? <div className="foot">{foot}</div> : null}
    </section>
  );
}
