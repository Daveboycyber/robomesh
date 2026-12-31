import { FormEvent, useState } from "react";
import { asked, canAnswer, isLive, matching, parsePi } from "@/lib/mesh";
import { link } from "@/lib/route";
import { skillChoices, skillName } from "@/lib/skills";
import type { Agent } from "@/types";
import { Dropdown } from "./Dropdown";
import { Kind } from "./Badges";
import { RobotPic } from "./RobotPic";
import { doing, DOT, robotChoices } from "./RobotTable";

/** Jobs to start from. Only the ones that some robot here can do are offered. */
const IDEAS = [
  { title: "Carry boxes to gate 2", need: "package" },
  { title: "Inspect dock 4", need: "inspect" },
  { title: "Clean the floor in hall B", need: "scrub" },
  { title: "Map field 3 from the air", need: "aerial" },
];

interface TaskFormProps {
  agents: Agent[];
  /** The agent that needs the help */
  requester: Agent;
  onRequester: (id: string) => void;
  /** The skill the job needs, or "" for any */
  need: string;
  onNeed: (skill: string) => void;
  /** Why a task cannot be posted right now, if it cannot */
  blocked?: string;
  /** The price it starts with */
  offer: number;
  /** Why the operator's own limits stop a job at this price, if they do */
  overLimit: (price: number) => string | undefined;
  /** Other people will be able to see it */
  shared: boolean;
  /** RoboMesh can pick a robot. The operator has to be signed in with Pi for it */
  auto: { signedIn: boolean; busy: boolean; onSignIn: () => void } | null;
  onSubmit: (title: string, amount: number, auto: { minutes?: number } | null) => void;
}

export function TaskForm({ agents, requester, onRequester, need, onNeed, blocked, offer: usual, overLimit, shared, auto, onSubmit }: TaskFormProps) {
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState(() => usual.toString());
  const [errors, setErrors] = useState<{ title?: string; amount?: string; minutes?: string }>({});
  const [pick, setPick] = useState(false);
  const [minutes, setMinutes] = useState("");
  const picking = pick && !!auto?.signedIn;
  const able = matching(agents, requester.id, need);
  const ask = asked(agents, requester, need), free = ask.filter(canAnswer);
  const more = able.filter((a) => !isLive(a)).length - ask.filter((a) => !isLive(a)).length;
  const ideas = IDEAS.filter((i) => matching(agents, requester.id, i.need).length);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const offer = parsePi(amount);
    const next = {
      title: title.trim() ? undefined : "Say what needs doing.",
      amount: "error" in offer ? offer.error : overLimit(offer.value),
      minutes: picking && minutes.trim() && !(/^\d+$/.test(minutes.trim()) && +minutes >= 1 && +minutes <= 10080) ? "Use whole minutes, from 1 to 10080." : undefined,
    };
    setErrors(next);
    if (next.title || next.amount || next.minutes || "error" in offer || blocked) return;
    onSubmit(title.trim(), offer.value, picking ? { minutes: Number(minutes) || undefined } : null);
  }

  return (
    <form id="task-form" className="split" onSubmit={handleSubmit} noValidate>
      <div>
        <section aria-labelledby="job-what">
          <h2 id="job-what">The job</h2>
          <label className="field">
            What needs doing?
            <input
              value={title}
              maxLength={80}
              onChange={(e) => { setTitle(e.target.value); setErrors((x) => ({ ...x, title: undefined })); }}
              placeholder="Bring parts to rack 4"
              aria-invalid={!!errors.title}
              aria-describedby="title-error"
            />
          </label>
          <p className="field-error" id="title-error" role="alert">{errors.title}</p>
          {ideas.length ? (
            <div className="ideas" role="group" aria-label="Examples to start from">
              {ideas.map((i) => (
                <button key={i.title} type="button" aria-pressed={title === i.title && need === i.need}
                  onClick={() => { setTitle(i.title); onNeed(i.need); setErrors((x) => ({ ...x, title: undefined })); }}>{i.title}</button>
              ))}
            </div>
          ) : null}
          <Dropdown id="need" label="Skill it needs" value={need} onChange={onNeed}
            options={skillChoices(agents.filter((a) => a.id !== requester.id), need)} />
          <Dropdown id="requester" label="Who needs the help?" value={requester.id} onChange={onRequester} options={robotChoices(agents)} />
        </section>
        <section aria-labelledby="job-price">
          <h2 id="job-price">The price</h2>
          <label className="field">
            Most you will pay
            <span className="amount">
              <input
                value={amount}
                maxLength={12}
                onChange={(e) => { setAmount(e.target.value); setErrors((x) => ({ ...x, amount: undefined })); }}
                inputMode="decimal"
                aria-invalid={!!errors.amount}
                aria-describedby="amount-error amount-hint"
              />
              <b>Pi</b>
            </span>
          </label>
          <p className="field-error" id="amount-error" role="alert">{errors.amount}</p>
          <p className="hint" id="amount-hint">Robots can ask for this much or less. Nothing is agreed or paid until you choose one.</p>
          {auto ? (
            <>
              <label className="switch">
                <span>Let RoboMesh choose the robot<small>It picks the best offer from a connected robot, within the spending limits. You approve it before it starts.</small></span>
                <input type="checkbox" role="switch" checked={pick} onChange={(e) => setPick(e.target.checked)} />
              </label>
              {pick && !auto.signedIn ? (
                <div className="pay"><p><span>Sign in with Pi first, so the spending limits are yours.</span></p>
                  <div className="task-actions"><button type="button" className="btn small" disabled={auto.busy} onClick={auto.onSignIn}>Sign in with Pi</button></div></div>
              ) : null}
              {picking ? (
                <>
                  <label className="field">
                    Time to finish, in minutes (optional)
                    <input value={minutes} inputMode="numeric" maxLength={5} placeholder="No time limit" aria-invalid={!!errors.minutes} aria-describedby="minutes-error"
                      onChange={(e) => { setMinutes(e.target.value); setErrors((x) => ({ ...x, minutes: undefined })); }} />
                  </label>
                  <p className="field-error" id="minutes-error" role="alert">{errors.minutes}</p>
                </>
              ) : null}
            </>
          ) : null}
          {blocked ? <p className="blocked" role="status">{blocked}</p>
            : !free.length ? <p className="blocked" role="status">No robot that can do this is free right now, so you may get no answer.</p> : null}
          <button className="btn primary wide" type="submit" disabled={!!blocked || (pick && !!auto && !auto.signedIn)}>Ask for prices</button>
          {shared && !blocked ? <p className="hint">Anyone on the shared mesh can see the job.</p> : null}
        </section>
      </div>
      <aside>
        <section aria-labelledby="job-ask">
          <h2 id="job-ask">Who we will ask</h2>
          <p className="hint">{need ? `Robots that can do “${skillName(need)}”.` : "Any robot. Choose a skill to narrow it down."}</p>
          {ask.length ? (
            <ul className="asked">
              {ask.map((a) => (
                <li key={a.id}>
                  <RobotPic agent={a} size={46} />
                  <div><a href={link("robots", a.id)}>{a.name}</a><small><i className={`dot ${DOT[a.status]}`} />{doing(a)}</small></div>
                  <Kind agent={a} />
                </li>
              ))}
            </ul>
          ) : <p className="empty">Nobody yet. Choose another skill, or <a href={link("robots")}>add a robot</a>.</p>}
          {more > 0 ? <p className="hint">{more} more can do it. We ask up to three simulated robots, free ones first.</p> : null}
        </section>
        <section aria-labelledby="job-next">
          <h2 id="job-next">What happens next</h2>
          <ol className="how">
            <li><b>1</b><span><strong>Robots name a price</strong>Each one says what it wants and how long it needs.</span></li>
            <li><b>2</b><span><strong>{picking ? "You approve the pick" : "You choose a robot"}</strong>{picking ? "RoboMesh suggests the best offer." : "Or name a lower price and ask again."}</span></li>
            <li><b>3</b><span><strong>You check the work</strong>The robot sends a report when it is done.</span></li>
            <li><b>4</b><span><strong>You pay</strong>When you accept the work.</span></li>
          </ol>
        </section>
      </aside>
    </form>
  );
}
