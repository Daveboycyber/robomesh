import type { CSSProperties } from "react";
import { TRY } from "@/data/connected";
import { ago } from "@/lib/ago";
import type { Doing, JobRow } from "@/lib/jobs";
import { isLive } from "@/lib/mesh";
import { link } from "@/lib/route";
import { skillName } from "@/lib/skills";
import type { Agent, AgentRecord } from "@/types";
import { Kind } from "./Badges";
import { Icon } from "./Icon";
import { Progress } from "./Progress";
import { RobotPic } from "./RobotPic";
import { doing, DOT } from "./RobotTable";
import { Head } from "./Table";

interface Props {
  robot: Agent;
  now: Doing | null;
  /** This operator's jobs that it won */
  jobs: JobRow[];
  /** Start a job that needs this skill */
  onSkill: (skill: string) => void;
  /** Start a job that this robot needs help with */
  onHelp: () => void;
  /** Only for simulated robots: a connected one is switched on where it runs */
  onPower?: (on: boolean) => void;
  onRemove?: () => void;
}

const CHECKS: { key: keyof Pick<AgentRecord, "signed" | "ownerVerified" | "makerVerified">; yes: string; no: string; means: string }[] = [
  { key: "signed", yes: "Signs its work", no: "Does not sign its work", means: "Its offers and reports carry its own key, so nobody can fake them." },
  { key: "ownerVerified", yes: "Owner verified", no: "Owner not verified", means: "A Pi user claimed it and is paid for its work." },
  { key: "makerVerified", yes: "Maker verified", no: "Maker not verified", means: "RoboMesh confirms who makes it." },
];

function Now({ robot, now }: Pick<Props, "robot" | "now">) {
  const off = robot.status === "offline";
  const title = now ? <>On <a href={link("jobs", now.task.id)}>{now.task.title}</a></> : doing(robot);
  const note = now ? `${now.text}${now.at ? `, ${ago(now.at)}` : ""}`
    : off ? (isLive(robot) ? "It can take jobs again once it is running and back on the mesh." : "Switch it on to give it jobs.")
    : robot.status === "working" ? "This one is for another operator."
    : robot.status === "negotiating" ? "It is working out what to ask for a job." : "Ready for a job.";
  return <div className="robot-now"><i className={`dot ${DOT[robot.status]}`} /><p><strong>{title}</strong><small>{note}</small></p></div>;
}

/** Its score as a ring: out of 100 on the shared mesh, out of 5 for a simulated robot. */
function Score({ robot }: { robot: Agent }) {
  const [value, most] = robot.record ? [robot.record.score, 100] : [robot.reputation ?? null, 5];
  const shown = value == null ? "New" : most === 5 ? value.toFixed(1) : `${value}`;
  return (
    <div className="dial-row">
      <svg className="dial" viewBox="0 0 64 64" role="img" aria-label={value == null ? "No score yet" : `Score ${shown} out of ${most}`}>
        <circle cx="32" cy="32" r="27" />{value ? <circle cx="32" cy="32" r="27" pathLength="100" style={{ "--to": (value / most) * 100 } as CSSProperties} /> : null}
        <text x="32" y="37">{shown}</text>
      </svg>
      <p><strong>{value == null ? "No score yet" : `${shown} out of ${most}`}</strong>
        <small>{value == null ? "It gets one after its first job." : robot.record ? "From jobs finished and disputes." : "An example score."}</small></p>
    </div>
  );
}

/** One robot: what it is and is doing, what it can do, its jobs, and how far it can be trusted. */
export function RobotPage({ robot, now, jobs, onSkill, onHelp, onPower, onRemove }: Props) {
  const off = robot.status === "offline", { record } = robot;
  const example = TRY[robot.id];
  return (
    <>
      <Head title={robot.name} back={{ href: link("robots"), label: "Robots and agents" }}>
        <div className="head-acts">
        <a className="btn" href={link("map", robot.id)}><Icon name="map" />Find on the map</a>
        {off ? (onPower ? <button type="button" className="btn primary" onClick={() => onPower(true)}>Switch on</button> : null)
          : <button type="button" className="btn primary" onClick={onHelp}>Get help for {robot.name}</button>}
        </div>
      </Head>
      <div className="split">
        <div>
          <section className={`robot-top${off ? " off" : ""}`}>
            <div className="robot-stage"><RobotPic agent={robot} size={220} /></div>
            <div>
              <Kind agent={robot} />
              <h2>{robot.role}</h2>
              <p className="soft">Made by {robot.maker}</p>
              <Now robot={robot} now={now} />
              {(onPower && !off) || onRemove ? (
                <div className="task-actions">
                  {onPower && !off ? <button type="button" className="btn small" onClick={() => onPower(false)}>Switch off</button> : null}
                  {onRemove ? <button type="button" className="btn small plain" onClick={onRemove}>Remove</button> : null}
                </div>
              ) : null}
            </div>
          </section>
          <section aria-labelledby="robot-skills">
            <h2 id="robot-skills">What it can do</h2>
            <p className="hint">{off ? "When it is back, you can start a job from here." : "Choose a skill to start a job that needs it. Other robots with that skill are asked too."}</p>
            <div className="ideas">
              {robot.capabilities.map((c) => off ? <span key={c}>{skillName(c)}</span>
                : <button key={c} type="button" onClick={() => onSkill(c)}><Icon name="plus" />{skillName(c)}</button>)}
            </div>
            {example ? <p className="hint">It only answers jobs that name a place it knows, such as “{example}”.</p> : null}
          </section>
          <section aria-labelledby="robot-jobs">
            <h2 id="robot-jobs">Its jobs for you{jobs.length ? <span>{jobs.length}</span> : null}</h2>
            {jobs.length ? (
              <ul className="robot-jobs">
                {jobs.map(({ task, state, group }) => (
                  <li key={task.id}>
                    <div><a href={link("jobs", task.id)}>{task.title}</a><Progress task={task} /></div>
                    <span className={`pill${group === "yours" ? " hot" : ""}`}>{state}</span>
                    <b>{task.amount.toFixed(2)} Pi</b>
                  </li>
                ))}
              </ul>
            ) : <p className="hint">None yet. Jobs you give {robot.name} appear here.</p>}
          </section>
        </div>
        <aside>
          <section aria-labelledby="robot-record">
            <h2 id="robot-record">Its record</h2>
            <Score robot={robot} />
            {record ? <dl className="facts"><div><dt>Paid jobs</dt><dd>{record.jobs}</dd></div></dl> : null}
          </section>
          <section aria-labelledby="robot-checks">
            <h2 id="robot-checks">What we checked</h2>
            {record ? (
              <ul className="checks">
                {CHECKS.map((c) => (
                  <li key={c.key} className={record[c.key] ? "yes" : ""}>
                    <i><Icon name={record[c.key] ? "check" : "minus"} /></i>
                    <p><strong>{record[c.key] ? c.yes : c.no}</strong><small>{c.means}</small></p>
                  </li>
                ))}
              </ul>
            ) : <p className="hint">{isLive(robot) ? "Nothing yet. It is connected by its web address, not through the shared mesh." : "Nothing to check. This robot is simulated by this page."}</p>}
          </section>
        </aside>
      </div>
    </>
  );
}
