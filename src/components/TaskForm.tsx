import { FormEvent, useState } from "react";
import { matching, parsePi } from "@/lib/mesh";
import { skillChoices } from "@/lib/skills";
import type { Agent } from "@/types";
import { Dropdown } from "./Dropdown";
import { robotChoices } from "./RobotTable";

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
  const [title, setTitle] = useState("Relay crate to dock 2");
  const [amount, setAmount] = useState(() => usual.toString());
  const [errors, setErrors] = useState<{ title?: string; amount?: string; minutes?: string }>({});
  const [pick, setPick] = useState(false);
  const [minutes, setMinutes] = useState("");
  const picking = pick && !!auto?.signedIn;
  const able = matching(agents, requester.id, need);
  const free = able.filter((a) => a.status !== "working");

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
    <form id="task-form" onSubmit={handleSubmit} noValidate>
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
      <div className="field-row">
        <Dropdown id="need" label="Skill it needs" value={need} onChange={onNeed}
          options={skillChoices(agents.filter((a) => a.id !== requester.id), need)} />
        <label className="field">
          Most you will pay (Pi)
          <input
            value={amount}
            maxLength={12}
            onChange={(e) => { setAmount(e.target.value); setErrors((x) => ({ ...x, amount: undefined })); }}
            inputMode="decimal"
            aria-invalid={!!errors.amount}
            aria-describedby="amount-error"
          />
        </label>
      </div>
      <p className="field-error" id="amount-error" role="alert">{errors.amount}</p>
      <Dropdown id="requester" label="Who needs the help?" value={requester.id} onChange={onRequester} options={robotChoices(agents)} />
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
      <p className="hint">
        {blocked ? null : !free.length ? <strong>{able.map((a) => a.name).join(", ")} can do this, but {able.length === 1 ? "is" : "are"} on another job and may not answer. </strong> : null}
        {blocked ? null : `We will ask ${able.length === 1 ? able[0].name : `${able.length} robots`} for a price${free.length && free.length < able.length ? `, ${able.length - free.length} of them on another job` : ""}. ${requester.name} will not bid on its own job.`}
        {shared && !blocked ? " Anyone on the shared mesh can see the job." : ""}
      </p>
      {blocked ? <p className="blocked" role="status">{blocked}</p> : null}
      <button className="btn primary wide" type="submit" disabled={!!blocked || (pick && !!auto && !auto.signedIn)}>Ask for prices</button>
    </form>
  );
}
