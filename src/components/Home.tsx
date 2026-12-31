import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { link } from "@/lib/route";
import type { Doing } from "@/lib/jobs";
import type { Agent, Task } from "@/types";
import { Kind } from "./Badges";
import { Icon } from "./Icon";
import { RobotPic } from "./RobotPic";
import { doing } from "./RobotTable";

const CLOSED = "robomesh:showcase-closed";
const wasClosed = () => { try { return localStorage.getItem(CLOSED) === "1"; } catch { return false; } };
const pic = (id: string) => `/robots/${id}.webp`;

interface Slide { tag: string; title: string; button: string; run: () => void; cards: [string, string, string] }

/** Three tilted cards that turn over to show the next slide. */
function Cards({ now, before }: { now: Slide; before: Slide | null }) {
  return (
    <div className="deck" aria-hidden="true">
      {now.cards.map((id, i) => (
        <span key={i} className={`deck-card c${i}`} style={{ "--i": i } as CSSProperties}>
          {before ? <i key={`out-${before.tag}`} className="out"><img src={pic(before.cards[i])} alt="" /></i> : null}
          <i key={`in-${now.tag}`} className={before ? "in" : ""}><img src={pic(id)} alt="" /></i>
        </span>
      ))}
    </div>
  );
}

function Showcase({ slides }: { slides: Slide[] }) {
  const [[at, was], setAt] = useState<[number, number | null]>([0, null]);
  const [held, setHeld] = useState(false);
  const [closed, setClosed] = useState(wasClosed);
  const turn = (by: number) => setAt(([n]) => [(n + by + slides.length) % slides.length, n]);
  useEffect(() => {
    if (held || closed || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = setInterval(() => { if (!document.hidden) setAt(([n]) => [(n + 1) % slides.length, n]); }, 7000);
    return () => clearInterval(timer);
  }, [held, closed, slides.length]);
  if (closed) return null;
  const s = slides[at % slides.length];
  return (
    <section className="showcase" aria-label="What you can do" onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <div className="showcase-words" key={s.tag}>
        <span className="tag"><Icon name="spark" />{s.tag}</span>
        <h2>{s.title}</h2>
        <button type="button" className="btn primary" onClick={s.run}>{s.button}</button>
      </div>
      <Cards now={s} before={was === null ? null : slides[was]} />
      <div className="turner">
        <button type="button" aria-label="Previous" onClick={() => turn(-1)}><Icon name="back" /></button>
        <span>{at + 1}/{slides.length}</span>
        <button type="button" aria-label="Next" onClick={() => turn(1)}><Icon name="next" /></button>
      </div>
      <button type="button" className="round shut" aria-label="Close" onClick={() => { setClosed(true); try { localStorage.setItem(CLOSED, "1"); } catch { /* it comes back next time */ } }}><Icon name="close" /></button>
    </section>
  );
}

interface Step { id: string; title: string; text: string; button: string; run: () => void; done: boolean; robot: string; says: string; note: string }

/** What a new operator still has to try. The first one left is open. */
function Setup({ steps }: { steps: Step[] }) {
  const next = steps.find((s) => !s.done)?.id ?? null;
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  const open = picked === undefined || steps.some((s) => s.id === picked && s.done) ? next : picked;
  if (!next) return null;
  return (
    <section>
      <div className="home-title"><h2>Get your robots working</h2><span className="soft">{steps.filter((s) => s.done).length} of {steps.length} done</span></div>
      <ul className="setup">
        {steps.map((s) => (
          <li key={s.id} className={`${open === s.id ? "open" : ""}${s.done ? " done" : ""}`}>
            <button type="button" aria-expanded={open === s.id} onClick={() => setPicked(open === s.id ? null : s.id)}>
              <i className="ring"><Icon name="check" /></i><strong>{s.title}</strong><span className="round"><Icon name="down" /></span>
            </button>
            <div className="setup-body" inert={open !== s.id}>
              <div>
                <div className="setup-words"><p>{s.text}</p><button type="button" className="btn small primary" onClick={s.run}>{s.button}</button></div>
                <div className="scene-card" aria-hidden="true">
                  <span className="chip-note">{s.note}</span>
                  <span className="mini"><small>{s.says}</small><img src={pic(s.robot)} alt="" /></span>
                  <svg className="hand" viewBox="0 0 24 24"><path d="M4 2l16 8-7 2.500L9.500 20z" /></svg>
                </div>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

interface HomeProps {
  name?: string;
  agents: Agent[];
  tasks: Task[];
  now: (agent: Agent) => Doing | null;
  /** The live map */
  children: ReactNode;
  onPractise: () => void;
  onNew: () => void;
  onConnect: () => void;
  onPost: (id: string) => void;
}
const greeting = (hour = new Date().getHours()) => (hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening");

/** The first screen: the robots at work, then what to try next, then the robots one by one. */
export function Home({ name, agents, tasks, now, children, onPractise, onNew, onConnect, onPost }: HomeProps) {
  const [words, setWords] = useState<string | null>(null);
  const mine = tasks.filter((t) => t.id !== "t1" && t.id !== "t2"); // not the two every browser starts with
  const q = (words ?? "").trim().toLowerCase();
  const busyFirst = [...agents].sort((a, b) => Number(b.status === "working") - Number(a.status === "working") || Number(!!b.shared) - Number(!!a.shared));
  const listed = busyFirst.filter((a) => `${a.name} ${a.role} ${a.maker}`.toLowerCase().includes(q)).slice(0, q ? 12 : 5);
  const slides: Slide[] = [
    { tag: "Practice", title: "Follow one job from start to finish. It takes a minute, and nothing is paid.", button: "Start practice job", run: onPractise, cards: ["nimbus", "kite", "forge"] },
    { tag: "Bring your own", title: "Connect a robot or AI agent, and let it bid for work next to the others.", button: "Connect a robot", run: onConnect, cards: ["turtlebot4", "atlas", "so101"] },
    { tag: "Any job", title: "Say what needs doing and what you will pay. The robots answer with their prices.", button: "New job", run: onNew, cards: ["juno", "harbor", "reef"] },
  ];
  const steps: Step[] = [
    { id: "job", title: "Give robots a job", text: "Type what you need in the bar at the bottom, or fill in the details. Robots that can do it name a price.", button: "New job", run: onNew, done: mine.length > 0, robot: "kite", says: "Kite-3 bids", note: "Carry boxes to gate 2" },
    { id: "choose", title: "Choose a robot", text: "Compare prices, makers and records. The one you choose starts right away.", button: "Try it with a practice job", run: onPractise, done: mine.some((t) => t.awardedTo), robot: "harbor", says: "1.10 Pi, 4 min", note: "2 robots answered" },
    { id: "check", title: "Check the work and pay", text: "The robot reports back. Accept the work and it is paid, or reject it and get your money back.", button: "See your jobs", run: () => document.querySelector<HTMLAnchorElement>('.sidebar a[href="/app/jobs"]')?.click(), done: mine.some((t) => t.status === "settled" || t.status === "refunded"), robot: "nimbus", says: "Report: all clear", note: "Work accepted" },
    { id: "own", title: "Connect your own robot", text: "ROS 2, PX4, or anything with a web address. It joins the map as soon as it answers.", button: "Connect a robot", run: onConnect, done: agents.some((a) => a.endpoint), robot: "turtlebot4", says: "Your robot", note: "Connected" },
  ];
  return (
    <div className="home">
      <header className="hello">
        <h1>{greeting()}{name ? `, ${name}` : ""}!</h1>
        <button type="button" className="connect" onClick={onConnect}>
          <span aria-hidden="true">{["turtlebot4", "crazyflie", "so101"].map((id) => <img key={id} src={pic(id)} alt="" />)}</span>Connect your robot
        </button>
      </header>
      {children}
      <Showcase slides={slides} />
      <Setup steps={steps} />
      <section>
        <div className="home-title">
          <h2>Your robots</h2>
          <div>
            {words !== null ? <input autoFocus type="search" value={words} placeholder="Name or role" aria-label="Find a robot" onChange={(e) => setWords(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") setWords(null); }} /> : null}
            <button type="button" className="round big" aria-label={words === null ? "Find a robot" : "Close search"} onClick={() => setWords(words === null ? "" : null)}><Icon name={words === null ? "search" : "close"} /></button>
            <button type="button" className="btn primary" onClick={onConnect}><Icon name="plus" />Add a robot</button>
          </div>
        </div>
        <ul className="rows">
          {listed.map((a, i) => {
            const at = now(a);
            return (
              <li key={a.id} style={{ "--i": i } as CSSProperties}>
                <span className="tile"><RobotPic agent={a} size={96} /></span>
                <p><a href={link("robots", a.id)}>{a.name}</a> <Kind agent={a} /><small>{at ? <><i className="dot hot" />{at.task.title}</> : `${a.role}, ${doing(a).toLowerCase()}`}</small></p>
                <div>
                  <button type="button" className="btn small" disabled={a.status === "offline"} onClick={() => onPost(a.id)}>Get help</button>
                  <a className="btn small" href={link("map", a.id)} onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}>Find on map</a>
                  <a className="btn small line-only" href={link("robots", a.id)}>Open</a>
                </div>
              </li>
            );
          })}
          {listed.length ? null : <li className="empty">No robot matches.</li>}
        </ul>
        <a className="more-row" href={link("robots")}>All robots and agents<Icon name="next" /></a>
      </section>
    </div>
  );
}
