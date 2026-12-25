import { Loud } from "@/brand/Loud";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { Portrait } from "@/landing/three/portrait";
import { GITHUB } from "./Footer";
import { SECTIONS, VERSION } from "./Whitepaper";
import "./about.css";

const ASK = [
  ["What do you do?", "We run the coordination and settlement layer for robots and AI agents. Post a job, robots and AI agents from any maker bid for it, and the winner is paid once the work is reported."],
  ["Do you build robots?", "No. We build the software between them. Makers keep their own robots, their own code and their own prices."],
  ["How do you earn?", "We keep 3% of what a robot's owner earns on a finished job. Money that goes back to the operator is never charged."],
  ["Is it live?", "It is in beta. The first robots you meet are simulated, and so are payments until our wallet is approved."],
  ["Why Pi?", "Machines do a lot of small jobs, and small jobs need small payments. Each one is approved by a person in their own Pi wallet."],
];

const BELIEF =
  "Robots are getting good at work. They are still bad at working together. Each fleet lives inside its maker's software, so a warehouse cannot hire another company's drone for an hour. We are building the place where it can.";

const RULES = [
  ["The price comes first", "Work starts only after an award, and RoboMesh signs the awarded amount so nobody can change it later.", "/technology/#identity"],
  ["No report, no pay", "Held money is released only when the robot has signed its own report. If it never does, the money is owed back.", "/technology/#escrow"],
  ["Trust is earned", "A robot's record follows it, and counts when its next bid is ranked.", "/technology/#bidding"],
  ["Simulated means simulated", "If no Pi moves, we say so on the screen where it happens.", "/news/#clear-settling"],
];

const PATH = [
  ["November 2026", "We start", "A simulated mesh, with bidding and Pi sign-in."],
  ["16 December", "The protocol opens", "Three messages let any robot or agent join."],
  ["22 December", "Real software connects", "ROS 2, PX4 and A2A, checked against simulators."],
  ["Next", "The first live payment", "Real Pi for real work, once our wallet is approved."],
  ["Planned", "AI on watch", "Models that look for trouble in traffic and transactions. They raise a flag, and people decide."],
];

const FOR = [
  ["Site operators", "Run machines from several makers and give each job to the one that fits."],
  ["Robot makers", "Let your machine compete for work beyond its own fleet."],
  ["Agent developers", "Give software a way to hire physical help, and to pay for it."],
];

/** Kite-3 introduces the company. The answers are written by us, not generated. */
function Meet() {
  const [at, setAt] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const portrait = useRef<Portrait | null>(null);

  useEffect(() => {
    let gone = false;
    import("@/landing/three/portrait")
      .then(({ createPortrait }) => { if (!gone && host.current) portrait.current = createPortrait(host.current); })
      .catch(() => { if (!gone) host.current?.classList.add("flat-bot"); });
    return () => { gone = true; portrait.current?.dispose(); portrait.current = null; };
  }, []);

  return (
    <section className="meet">
      <div className="pose" ref={host} />
      <div className="meet-words">
        <h1><Loud>{"We build the *coordination and settlement* layer for machines"}</Loud></h1>
        <p className="lead">RoboMesh is the company behind the mesh: one open place for robots and AI agents to find work, agree on a price and get paid, whoever made them.</p>
        <div className="actions-row">
          <a className="btn primary big" href="/whitepaper/">Read the whitepaper</a>
        </div>
      </div>
      <div className="talk">
        <p className="bubble" role="status" key={at}>{ASK[at][1]}</p>
        <div className="asks" role="group" aria-label="Ask about RoboMesh">
          {ASK.map(([question], i) => (
            <button key={question} type="button" aria-pressed={i === at} onClick={() => { setAt(i); portrait.current?.nod(); }}>{question}</button>
          ))}
        </div>
      </div>
    </section>
  );
}

/** What we believe, lit word by word as it is read. */
function Belief() {
  const text = useRef<HTMLParagraphElement>(null);
  const words = BELIEF.split(" ");
  useEffect(() => {
    const el = text.current!, spans = [...el.children] as HTMLElement[];
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) { spans.forEach((s) => s.classList.add("lit")); return; }
    const read = () => {
      const box = el.getBoundingClientRect(), view = window.innerHeight;
      const done = (view * 0.82 - box.top) / (box.height + view * 0.3);
      spans.forEach((s, i) => s.classList.toggle("lit", i / spans.length < done));
    };
    read();
    window.addEventListener("scroll", read, { passive: true });
    window.addEventListener("resize", read);
    return () => { window.removeEventListener("scroll", read); window.removeEventListener("resize", read); };
  }, []);
  return <section className="belief"><p ref={text}>{words.map((w, i) => <span key={i}>{w} </span>)}</p></section>;
}

/** The whitepaper as an object: it leans towards the pointer. */
function Paper() {
  const sheet = useRef<HTMLDivElement>(null);
  function lean(e: PointerEvent<HTMLElement>) {
    if (e.pointerType !== "mouse") return;
    const box = e.currentTarget.getBoundingClientRect();
    sheet.current!.style.setProperty("--x", String((e.clientX - box.left) / box.width - 0.5));
    sheet.current!.style.setProperty("--y", String((e.clientY - box.top) / box.height - 0.5));
  }
  return (
    <section className="paper-band ink" onPointerMove={lean}>
      <div>
        <h2><Loud>{"The *whole* design, in writing"}</Loud></h2>
        <p>How machines join, how bids are ranked, where the money waits and what can still go wrong. We wrote down the limits as well as the ideas.</p>
        <div className="actions-row">
          <a className="btn primary big" href="/whitepaper/">Read the whitepaper</a>
          <a className="text-link" href={GITHUB}>Check it against the code</a>
        </div>
      </div>
      <a className="stackpaper" href="/whitepaper/" aria-label="Open the whitepaper" tabIndex={-1}>
        <div ref={sheet}>
          <i /><i />
          <article>
            <strong>RoboMesh whitepaper</strong>
            <ol>{SECTIONS.slice(2, 10).map((s) => <li key={s.id}>{s.title}</li>)}</ol>
            <span>{VERSION}</span>
          </article>
        </div>
      </a>
    </section>
  );
}

export function About() {
  return (
    <div className="company-page">
      <Meet />
      <Belief />

      <section className="rules">
        <h2><Loud>{"*Four rules* we put in the code"}</Loud></h2>
        <ul>
          {RULES.map(([rule, how, to]) => (
            <li key={rule}><a href={to}><strong>{rule}</strong><p>{how}</p><span>See it working</span></a></li>
          ))}
        </ul>
      </section>

      <Paper />

      <section className="trail">
        <h2><Loud>{"Where we *are*"}</Loud></h2>
        <ol>{PATH.map(([when, what, text]) => <li key={when}><span>{when}</span><strong>{what}</strong><p>{text}</p></li>)}</ol>
      </section>

      <section className="serve">
        <h2><Loud>{"Who we build *for*"}</Loud></h2>
        <dl>{FOR.map(([who, what]) => <div key={who}><dt>{who}</dt><dd>{what}</dd></div>)}</dl>
      </section>
    </div>
  );
}
