import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { parsePi } from "@/lib/mesh";
import type { AutoPick } from "@/lib/settle";
import type { Settings, Theme } from "@/lib/settings";
import type { Agent, Operator } from "@/types";
import { Dropdown } from "./Dropdown";
import { robotChoices } from "./RobotTable";

interface Props {
  settings: Settings;
  onChange: (change: Partial<Settings>) => void;
  agents: Agent[];
  operator: Operator | null;
  busy: boolean;
  /** The server's own limits for robots that RoboMesh picks. Null until it has answered */
  autoPick: AutoPick | null;
  /** The part to go to, from the address */
  at: string | null;
  onSignIn: () => void;
  onSignOut: () => void;
  onDownload: () => void;
  onRestart: () => void;
}

const dollars = (usd: number, price: number) => `$${usd}, about ${Math.floor(usd / price).toLocaleString("en")} Pi`;
const THEMES: { id: Theme; label: string }[] = [{ id: "light", label: "Light" }, { id: "dark", label: "Dark" }, { id: "device", label: "Match my device" }];

export function SettingsPage({ settings: s, onChange, agents, operator, busy, autoPick, at, onSignIn, onSignOut, onDownload, onRestart }: Props) {
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!at) return;
    const part = document.getElementById(`settings-${at}`);
    // After the screen has arrived, so that it is measured where it ends up
    const timer = setTimeout(() => part?.scrollIntoView({ block: "start" }), 60);
    part?.classList.add("pointed");
    return () => clearTimeout(timer);
  }, [at]);
  return (
    <div className="settings">
      <Part id="limits" title="Spending limits" about="This page will not post a job or choose a robot past these. They are kept in this browser, so set them on each device you use.">
        <Switch label="Pause new work" note="No new jobs and no robots chosen until you turn this off. Work already given out carries on." on={s.paused} onChange={(paused) => onChange({ paused })} />
        <Limits settings={s} onChange={onChange} />
      </Part>
      <Part title="Automatic picking" about="When you let RoboMesh choose a robot, the server keeps to these limits on every device. You still approve each robot.">
        {autoPick?.ready && autoPick.price ? (
          <>
            <dl className="spend">
              <div><dt>Most for one job</dt><dd>{dollars(autoPick.limits.maxPerTaskUsd, autoPick.price.usd)}</dd></div>
              <div><dt>Most in one hour</dt><dd>{dollars(autoPick.limits.maxPerHourUsd, autoPick.price.usd)}</dd></div>
              <div><dt>Most for one robot in a day</dt><dd>{dollars(autoPick.limits.maxPerRobotDayUsd, autoPick.price.usd)}</dd></div>
            </dl>
            <p className="hint">1 Pi is about ${autoPick.price.usd.toPrecision(3)}, from {autoPick.price.from.length} price sources that agree. It updates by itself.</p>
          </>
        ) : <p className="hint">Automatic picking is not available on this server right now. You can choose robots yourself.</p>}
      </Part>
      <Part title="New jobs" about="What the form starts with. You can still change each job.">
        <Start settings={s} onChange={onChange} agents={agents} />
      </Part>
      <Part title="Appearance" about="For this dashboard, on this device.">
        <fieldset className="themes" aria-label="Colours">
          {THEMES.map((t) => (
            <label key={t.id}><input type="radio" name="theme" checked={s.theme === t.id} onChange={() => onChange({ theme: t.id })} /><i className={`look ${t.id}`} aria-hidden="true" />{t.label}</label>
          ))}
        </fieldset>
      </Part>
      <Part id="notifications" title="Notifications" about="For when RoboMesh is open in a tab you are not looking at.">
        <Notify on={s.notify} onChange={(notify) => onChange({ notify })} />
      </Part>
      <Part id="paired" title="Paired robots" about="A robot you paired with can share its location in later jobs without a new code.">
        <Paired />
      </Part>
      <Part id="account" title="Account" about="Pi tells RoboMesh your username and nothing else about you.">
        {operator ? (
          <div className="line"><p>Signed in as <strong>@{operator.username}</strong></p><button type="button" className="btn small" disabled={busy} onClick={onSignOut}>Sign out</button></div>
        ) : (
          <div className="line"><p>You are not signed in. You only need to for paying, and for claiming a robot.</p><button type="button" className="btn small" disabled={busy} onClick={onSignIn}>Sign in with Pi</button></div>
        )}
      </Part>
      <Part title="Your data" about="Your jobs and history are in this browser.">
        <div className="line"><p>Save your jobs, history and settings as a file. Keys and room messages are left out.</p><button type="button" className="btn small" onClick={onDownload}>Download</button></div>
        <div className="line">
          <p>{sure ? "This clears your jobs, history and added robots, and cancels jobs that are still getting prices. Settings stay. It cannot be undone." : "Start over with the example jobs and robots."}</p>
          {sure ? (
            <span className="pair"><button type="button" className="btn small primary" disabled={busy} onClick={onRestart}>Yes, start over</button><button type="button" className="btn small plain" onClick={() => setSure(false)}>Keep them</button></span>
          ) : <button type="button" className="btn small" disabled={busy} onClick={() => setSure(true)}>Start over</button>}
        </div>
      </Part>
    </div>
  );
}

const Part = ({ id, title, about, children }: { id?: string; title: string; about: string; children: ReactNode }) => (
  <section id={id ? `settings-${id}` : undefined}><div><h2>{title}</h2><p className="hint">{about}</p></div><div>{children}</div></section>
);

function Switch({ label, note, on, off, onChange }: { label: string; note?: string; on: boolean; off?: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="switch">
      <span>{label}{note ? <small>{note}</small> : null}</span>
      <input type="checkbox" role="switch" checked={on} disabled={off} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

/** An empty box is no limit. */
const readLimit = (text: string) => (text.trim() ? parsePi(text) : { value: null });

function Limits({ settings, onChange }: Pick<Props, "settings" | "onChange">) {
  const [job, setJob] = useState(settings.perJob?.toString() ?? "");
  const [day, setDay] = useState(settings.perDay?.toString() ?? "");
  const [said, setSaid] = useState<{ text: string; bad?: boolean }>({ text: "" });
  function save(e: FormEvent) {
    e.preventDefault();
    const perJob = readLimit(job), perDay = readLimit(day);
    if ("error" in perJob) return setSaid({ text: perJob.error, bad: true });
    if ("error" in perDay) return setSaid({ text: perDay.error, bad: true });
    if (perJob.value !== null && perDay.value !== null && perJob.value > perDay.value) return setSaid({ text: "The limit for one job cannot be more than the limit for a day.", bad: true });
    onChange({ perJob: perJob.value, perDay: perDay.value });
    setSaid({ text: "Limits saved." });
  }
  return (
    <form onSubmit={save} noValidate>
      <div className="field-row">
        <label className="field">Most for one job (Pi)<input value={job} inputMode="decimal" maxLength={12} placeholder="No limit" onChange={(e) => { setJob(e.target.value); setSaid({ text: "" }); }} /></label>
        <label className="field">Most in a day (Pi)<input value={day} inputMode="decimal" maxLength={12} placeholder="No limit" onChange={(e) => { setDay(e.target.value); setSaid({ text: "" }); }} /></label>
      </div>
      <Save said={said} label="Save limits" />
    </form>
  );
}

function Start({ settings, onChange, agents }: Pick<Props, "settings" | "onChange" | "agents">) {
  const [offer, setOffer] = useState(settings.offer.toString());
  const [requester, setRequester] = useState(agents.some((a) => a.id === settings.requester) ? settings.requester : agents[0].id);
  const [said, setSaid] = useState<{ text: string; bad?: boolean }>({ text: "" });
  function save(e: FormEvent) {
    e.preventDefault();
    const price = parsePi(offer);
    if ("error" in price) return setSaid({ text: price.error, bad: true });
    onChange({ offer: price.value, requester });
    setSaid({ text: "Saved. New jobs start with this." });
  }
  return (
    <form onSubmit={save} noValidate>
      <Dropdown id="usual-robot" label="Robot that usually needs help" value={requester} onChange={(id) => { setRequester(id); setSaid({ text: "" }); }}
        options={robotChoices(agents, true)} />
      <label className="field">Usual price (Pi)<input value={offer} inputMode="decimal" maxLength={12} onChange={(e) => { setOffer(e.target.value); setSaid({ text: "" }); }} /></label>
      <Save said={said} label="Save" />
    </form>
  );
}
const Save = ({ said, label }: { said: { text: string; bad?: boolean }; label: string }) => (
  <div className="save"><button type="submit" className="btn small primary">{label}</button><p role="status" className={said.bad ? "field-error" : "hint"}>{said.text}</p></div>
);

function Notify({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const can = "Notification" in window;
  const [refused, setRefused] = useState(can && Notification.permission === "denied");
  async function flip(next: boolean) {
    if (next && (await Notification.requestPermission()) !== "granted") return setRefused(true);
    setRefused(false);
    onChange(next);
  }
  return (
    <>
      <Switch label="Tell me when something needs me" note="A job to decide on, a robot to pair with, or a helper that wants to join." on={on && can && !refused} off={!can} onChange={(next) => void flip(next)} />
      {!can ? <p className="hint">This browser cannot show notifications.</p> : refused ? <p className="field-error" role="status">Your browser is blocking notifications from this site. Allow them in its settings, then try again.</p> : null}
    </>
  );
}

function Paired() {
  const [count, setCount] = useState<number | null>(null);
  const [problem, setProblem] = useState("");
  const failed = (error: Error) => setProblem(error.message);
  useEffect(() => { import("@/lib/rooms").then((r) => r.pairedCount()).then(setCount).catch(failed); }, []);
  return (
    <div className="line">
      <p>{problem || (count === null ? "Looking…" : count === 0 ? "None yet. You pair in a job's encrypted room." : `${count === 1 ? "One robot is" : `${count} robots are`} paired with this browser.`)}</p>
      {count ? <button type="button" className="btn small" onClick={() => void import("@/lib/rooms").then((r) => r.forgetPaired()).then(() => setCount(0)).catch(failed)}>Forget {count === 1 ? "it" : "them all"}</button> : null}
      {count ? <small>Rooms that are open now stay paired until their job ends.</small> : null}
    </div>
  );
}
