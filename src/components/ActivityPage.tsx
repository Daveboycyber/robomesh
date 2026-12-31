import { useState, type CSSProperties } from "react";
import { ago } from "@/lib/ago";
import { arrange, KIND, robotOf, type SortBy } from "@/lib/events";
import type { Doing, Happening, JobRow } from "@/lib/jobs";
import { goTo, link } from "@/lib/route";
import type { Agent, LedgerEntry, Task } from "@/types";
import { Kind } from "./Badges";
import { Dropdown } from "./Dropdown";
import { Icon, type IconName } from "./Icon";
import { STEPS, stepOf } from "./Progress";
import { RobotPic } from "./RobotPic";
import { Head } from "./Table";
import { Pop } from "./TopMenus";

const PAGE = 15;
const pi = (n: number) => `${+n.toFixed(2)} Pi`;
const exact = (at: number) => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" });

function Tone({ type }: { type: Happening["type"] }) {
  const k = KIND[type];
  return <span className={`tone ${k.tone ?? ""}`}><i><Icon name={k.icon} /></i>{k.text}</span>;
}

interface ListProps { items: Happening[]; tasks: Task[]; agents: Agent[]; busy: { agent: Agent; now: Doing }[] }
/** Everything that happened, to search, sort and open. */
export function ActivityPage({ items, tasks, agents, busy }: ListProps) {
  const [many, setMany] = useState(PAGE);
  const [words, setWords] = useState("");
  const [type, setType] = useState("all");
  const [job, setJob] = useState("all");
  const [[by, up], setSort] = useState<[SortBy, boolean]>(["when", false]);
  const shown = arrange(items, { words, type, job, by, up });
  const types = [...new Set(items.map((h) => KIND[h.type].text))].sort();
  const only = tasks.find((t) => t.id === job);
  const sort = (to: SortBy, label: string, className = "") => (
    <th className={className} aria-sort={by === to ? (up ? "ascending" : "descending") : "none"}>
      <button type="button" onClick={() => setSort([to, by === to ? !up : to !== "when"])}>{label}<Icon name="sort" /></button>
    </th>
  );
  const first = busy[0];
  return (
    <>
      <Head title="Activity"><a className="btn" href={link("map")}><Icon name="map" />Watch live</a><a className="btn primary" href={link("new")}><Icon name="plus" />New job</a></Head>
      <div className="body-pad spotlight">
        {first ? (
          <>
            <RobotPic agent={first.agent} size={64} />
            <p><small><i className="dot hot" />Working now</small><strong>{first.agent.name}</strong> <span>on {first.now.task.title}</span></p>
            <span className="tag">{first.now.text}</span>
            <a className="btn small" href={link("map", first.agent.id)}>Watch it</a>
            {busy.length > 1 ? <a className="more" href={link("robots")}>and {busy.length - 1} more</a> : null}
          </>
        ) : (
          <><p><small><i className="dot off" />Quiet right now</small><strong>No robot is working</strong></p><a className="btn small" href={link("new")}>Give one a job</a></>
        )}
      </div>
      <div className="seek">
        <label className="search"><Icon name="search" /><input type="search" value={words} placeholder="Search" aria-label="Search activity" onChange={(e) => { setWords(e.target.value); setMany(PAGE); }} /></label>
        <Dropdown id="activity-type" label="Show" value={type} onChange={(t) => { setType(t); setMany(PAGE); }} options={[{ value: "all", label: "All activity" }, ...types.map((t) => ({ value: t, label: t }))]} />
      </div>
      {only ? <p className="only">Only “{only.title}” <button type="button" className="link" onClick={() => setJob("all")}>Show all jobs</button></p> : null}
      <table className="roomy">
        <thead><tr><th>Event</th>{sort("job", "Job", "wide-only")}{sort("type", "Type")}{sort("when", "When", "wide-only")}<th className="wide-only"><span className="unseen">Actions</span></th></tr></thead>
        <tbody>
          {shown.slice(0, many).map((h, i) => {
            const task = tasks.find((t) => t.id === h.taskId), robot = robotOf(h, task, agents);
            return (
              <tr key={`${h.taskId}-${h.id}`} style={{ "--i": Math.min(i, 10) } as CSSProperties}>
                <td className="main"><div>{robot ? <RobotPic agent={robot} size={38} /> : null}<span><a href={link("activity", h.id)}>{h.message}</a><small className="phone-only">{h.title}, {ago(h.at)}</small></span></div></td>
                <td className="wide-only soft">{h.title}</td>
                <td><Tone type={h.type} /></td>
                <td className="wide-only soft nowrap"><time dateTime={new Date(h.at).toISOString()} title={exact(h.at)}>{ago(h.at)}</time></td>
                <td className="wide-only"><div className="row-acts">
                  <a className="btn small" href={link("activity", h.id)}>Details</a>
                  <a className="btn small" href={link("jobs", h.taskId)}>Open job</a>
                  <Pop label={`More for: ${h.message}`} className="row-menu" button={<Icon name="dots" />}>
                    <button type="button" data-close onClick={() => setJob(h.taskId)}><Icon name="search" />Only this job</button>
                    {robot ? <a href={link("map", robot.id)}><Icon name="map" />Find {robot.name} on the map</a> : null}
                    {robot ? <a href={link("robots", robot.id)}><Icon name="robots" />About {robot.name}</a> : null}
                  </Pop>
                </div></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {shown.length ? null : <p className="empty">{items.length ? "Nothing matches. Clear the search to see it all." : "Nothing yet. Prices, reports and payments on your jobs show up here."}</p>}
      {shown.length > many ? <button type="button" className="btn wide" onClick={() => setMany(many + PAGE)}>Show older</button> : null}
    </>
  );
}

/** The jobs, and what happened on the chosen one, beside the page of one event. */
export function ActivitySide({ event, items, tasks }: { event: Happening; items: Happening[]; tasks: Task[] }) {
  const with_ = tasks.filter((t) => t.history.length);
  const its = items.filter((h) => h.taskId === event.taskId).reverse();
  // Jobs with the same name are told apart by when they were posted
  return (
    <nav className="beside" aria-label="This job's activity">
      <a className="back" href={link("activity")}><Icon name="back" />All activity</a>
      <Dropdown id="activity-job" label="Job" value={event.taskId} onChange={(id) => { const to = items.find((h) => h.taskId === id); if (to) goTo(link("activity", to.id)); }}
        slim options={with_.map((t) => ({ value: t.id, label: t.title, note: with_.some((x) => x !== t && x.title === t.title) ? ago(t.createdAt, undefined, "narrow") : undefined }))} />
      <ol>
        {its.map((h) => <li key={h.id}><a href={link("activity", h.id)} aria-current={h.id === event.id ? "page" : undefined}><i><Icon name={KIND[h.type].icon} /></i><span>{KIND[h.type].text}<small>{h.message}</small></span></a></li>)}
      </ol>
    </nav>
  );
}

type Tab = "about" | "prices" | "report" | "money";
interface DetailProps { event: Happening; items: Happening[]; task: Task; row: JobRow; agents: Agent[]; ledger: LedgerEntry[] }
/** One thing that happened: what it means, and the job, robot, prices and money around it. */
export function ActivityDetail({ event, items, task, row, agents, ledger }: DetailProps) {
  const [tab, setTab] = useState<Tab>("about");
  const its = items.filter((h) => h.taskId === task.id).reverse(), at = its.findIndex((h) => h.id === event.id);
  const before = its[at - 1], after = its[at + 1];
  const k = KIND[event.type], robot = robotOf(event, task, agents), step = stepOf(task);
  const nameOf = (id: string) => agents.find((a) => a.id === id)?.name ?? "A robot that left";
  const prices = [...new Map(task.bids.map((b) => [b.agentId, b])).values()].sort((a, b) => a.amount - b.amount);
  const most = Math.max(task.offer ?? 0, ...prices.map((b) => b.amount));
  const money = ledger.find((l) => l.taskId === task.id), held = task.settlement?.state === "held" ? task.settlement : null;
  const all: [Tab, string, IconName, boolean][] = [
    ["about", "What it means", "knowledge", true], ["prices", "Prices", "tag", prices.length > 0],
    ["report", "Report", "jobs", !!task.proof], ["money", "Money", "payments", !!(money || held)],
  ];
  const tabs = all.filter(([, , , has]) => has);
  const over = task.status === "cancelled";
  const near = (h: Happening | undefined, label: string) => (h ? (
    <a className="near" href={link("activity", h.id)}><i><Icon name={KIND[h.type].icon} /></i><p><small>{label}</small>{h.message}</p><Icon name="next" /></a>
  ) : null);
  return (
    <>
      <Head title={k.title} back={{ href: link("activity"), label: "Activity" }}><Tone type={event.type} /></Head>
      <div className="split">
        <div>
          <section className="body-pad event-card">
            <h2>{event.message}</h2>
            <p className="soft"><time dateTime={new Date(event.at).toISOString()}>{exact(event.at)}</time>, {ago(event.at)}. Step {at + 1} of {its.length} on this job.</p>
            <div className="chips" role="group" aria-label="Show">
              {tabs.map(([id, label, icon]) => <button key={id} type="button" className="chip" aria-pressed={tab === id} onClick={() => setTab(id)}><Icon name={icon} />{label}</button>)}
            </div>
            <div className="tab" key={tab}>
              {tab === "about" ? (
                <>
                  <div className="callout"><i><Icon name={k.icon} /></i><p>{k.means}</p></div>
                  {near(before, "Just before")}{near(after, "What came next")}
                  {!after && row.group !== "done" ? <a className="near hot" href={link("jobs", task.id)}><i><Icon name="grip" /></i><p><small>Now</small>{row.text}</p><Icon name="next" /></a> : null}
                </>
              ) : tab === "prices" ? (
                <ul className="offers">
                  {prices.map((b) => (
                    <li key={b.agentId} className={b.agentId === task.awardedTo ? "won" : ""}>
                      <p><strong>{nameOf(b.agentId)}</strong>{b.agentId === task.awardedTo ? <span className="tag">Chosen</span> : null}<span>{pi(b.amount)}, {b.eta}</span></p>
                      <div className={`bar${b.agentId === task.awardedTo ? " best" : ""}`}><i style={{ width: `${(b.amount / most) * 100}%` }} /></div>
                    </li>
                  ))}
                  <li className="soft">You offered up to {pi(task.offer ?? task.amount)}.</li>
                </ul>
              ) : tab === "report" && task.proof ? (
                <dl className="facts">
                  <div><dt>Summary</dt><dd>{task.proof.summary}</dd></div>
                  {task.proof.telemetry ? <div><dt>Readings</dt><dd>{task.proof.telemetry}</dd></div> : null}
                  <div><dt>From</dt><dd>{task.proof.by === "agent" ? nameOf(task.awardedTo ?? "") : "You"}{task.proof.simulated ? ", simulated" : task.proof.signatureVerified ? ", signature checked" : ", not signed"}</dd></div>
                  <div><dt>Sent</dt><dd>{exact(task.proof.at)}</dd></div>
                  {task.proof.digest ? <div><dt>Fingerprint</dt><dd className="code">{task.proof.digest}</dd></div> : null}
                </dl>
              ) : (
                <dl className="facts">
                  {held ? <div><dt>Held</dt><dd>{pi(held.amount)}, until you accept or reject the work</dd></div> : null}
                  {money?.splits?.map((s) => <div key={s.role}><dt>{s.label}</dt><dd>{pi(s.pi)}</dd></div>)}
                  {money ? <div><dt>Total</dt><dd>{pi(money.pi)}{money.simulated ? ", simulated. No Pi moved" : ""}</dd></div> : null}
                  {money?.txid ? <div><dt>Transaction</dt><dd className="code">{money.txid}</dd></div> : null}
                </dl>
              )}
            </div>
          </section>
        </div>
        <aside>
          <section className="body-pad">
            <div className="side-title"><h2>{task.title}</h2><span className={`pill${row.group === "yours" ? " hot" : ""}`}>{row.state}</span></div>
            <div className="dial-row">
              <svg className="dial" viewBox="0 0 64 64" role="img" aria-label={over ? "Cancelled" : `${Math.min(step, 4)} of 4 steps done`}>
                <circle cx="32" cy="32" r="27" /><circle cx="32" cy="32" r="27" pathLength="100" style={{ "--to": over ? 0 : Math.max(4, step * 25) } as CSSProperties} />
                <text x="32" y="37">{over ? "–" : `${Math.min(step, 4)}/4`}</text>
              </svg>
              <p><small>{over ? "Closed" : step > 3 ? "Finished" : "Now at"}</small><strong>{over ? "Cancelled" : step > 3 ? row.state : STEPS[step]}</strong><small>{pi(task.amount)}{task.awardedTo ? "" : " at most"}</small></p>
            </div>
            <a className="btn wide" href={link("jobs", task.id)}>Open the job</a>
          </section>
          {robot ? (
            <section className="body-pad">
              <div className="side-title"><h2>{robot.name}</h2><Kind agent={robot} /></div>
              <RobotPic agent={robot} size={120} />
              <dl className="facts"><div><dt>Role</dt><dd>{robot.role}</dd></div><div><dt>Made by</dt><dd>{robot.maker}</dd></div></dl>
              <div className="card-links"><a href={link("map", robot.id)}>Find on the map</a><a href={link("robots", robot.id)}>Its page</a></div>
            </section>
          ) : null}
        </aside>
      </div>
    </>
  );
}
