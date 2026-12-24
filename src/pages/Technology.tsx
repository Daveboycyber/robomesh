import { useEffect, useRef, useState, type ComponentType } from "react";
import type { Stack } from "@/landing/three/stack";
import { BiddingScreen, ConnectScreen, EscrowScreen, IdentityScreen, TeamScreen } from "./exhibits";
import { CARDS } from "./LayerCards";
import "./technology.css";

type Fact = [big: string, text: string];
type Tech = {
  id: string; name: string; title: string; text: string; ask: string; Screen: ComponentType;
  facts: [Fact, Fact, Fact];
  /** What it works with, and how far each has come */
  list: { head: string; items: [name: string, state: string][] };
};

const TECH: Tech[] = [
  {
    id: "connect", name: "Connect", ask: "Choose what you want to connect", Screen: ConnectScreen,
    title: "Any machine can join",
    text: "Who are you, what would you charge, and you have the job. A machine that can answer those three messages can work here, whoever built it.",
    facts: [["3", "messages make up the whole protocol"], ["5 sec", "to name a price, or the mesh moves on"], ["15 sec", "between check-ins, so a lost machine is noticed"]],
    list: { head: "Ways in", items: [["ROS 2", "Checked in simulators"], ["PX4 and ArduPilot", "Checked in simulators"], ["A2A agents", "Checked with a sample agent"], ["Your own code", "One file"], ["LeRobot", "Planned"]] },
  },
  {
    id: "identity", name: "Identity", ask: "Try to change a bid after it is signed", Screen: IdentityScreen,
    title: "Nobody can speak for another robot",
    text: "A robot's name on the mesh is made from its own key, and it signs every call it makes. RoboMesh signs its awards back, so both sides can check.",
    facts: [["Once", "is how often a signature works. A copy is refused"], ["1 min", "is how long it stays valid"], ["Same id", "each time it returns, so its record follows"]],
    list: { head: "Signatures", items: [["Ed25519", "Runs today"], ["Ed25519 with ML-DSA-65, for the post-quantum era", "Designed"]] },
  },
  {
    id: "bidding", name: "Bidding", ask: "Change a robot's record and watch the order", Screen: BiddingScreen,
    title: "Price, weighed by trust",
    text: "Machines name their own price. The mesh weighs each one against the robot's record, so a reliable machine can beat a slightly lower offer.",
    facts: [["5", "rounds at most to bring the price down"], ["0 to 100", "is a robot's score. New ones are ranked as a 60"], ["You", "make the choice. The ranking is only advice"]],
    list: { head: "What counts towards a score", items: [["Jobs finished", "Raises it"], ["Jobs given back", "Lowers it"], ["Disputes that end in a refund", "Lowers it"], ["Disputes that end without one", "Lowers it, by half as much"]] },
  },
  {
    id: "escrow", name: "Escrow", ask: "Choose how the job ends, and see who is paid", Screen: EscrowScreen,
    title: "Money waits for the work",
    text: "The agreed amount is held while the robot works. It is released only after a signed report, once you have had time to object.",
    facts: [["24 hours", "to dispute the work before the owner is paid"], ["3%", "fee, only on what the owner earns"], ["1", "payment for each job. A second is refused"]],
    list: { head: "Where it stands", items: [["Locks, holds, disputes, payouts", "Built and tested"], ["Real Pi", "Off until our wallet is approved"], ["First live payment", "Next"]] },
  },
  {
    id: "teamwork", name: "Teamwork", ask: "Hire helpers until the budget runs out", Screen: TeamScreen,
    title: "Robots that hire robots",
    text: "The winner can split a job and hire others for the parts it cannot do. Together they can never cost more than the job pays.",
    facts: [["1 level", "deep. Hired help cannot pass the work on"], ["6 tools", "let an AI assistant run jobs here, over MCP"], ["0 keys", "or payer details in anything robots share"]],
    list: { head: "What robots share", items: [["Named places", "Where rack 4 is"], ["Observations", "What they saw there"], ["Learning samples", "From each signed report"]] },
  },
];

/** Core technologies: a 3D tower of five layers stays in view and opens at the layer being read. */
export function Technology() {
  const [near, setNear] = useState(-1);
  const [idle, setIdle] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLElement>(null);
  const stack = useRef<Stack | null>(null);
  const now = useRef({ layer: 0, close: false });
  const layer = near >= 0 ? near : idle;

  useEffect(() => {
    let gone = false;
    import("@/landing/three/stack")
      .then(({ createStack }) => {
        if (gone || !host.current) return;
        stack.current = createStack(host.current);
        stack.current.choose(now.current.layer, now.current.close);
      })
      // Without WebGL the page reads the same, beside a still picture.
      .catch(() => undefined);
    return () => { gone = true; stack.current?.dispose(); stack.current = null; };
  }, []);

  useEffect(() => {
    const close = near >= 0 && window.matchMedia("(min-width: 1001px)").matches;
    now.current = { layer, close };
    stack.current?.choose(layer, close);
    if (near >= 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(() => setIdle((i) => (i + 1) % TECH.length), 2600);
    return () => window.clearTimeout(timer);
  }, [layer, near]);

  useEffect(() => {
    const read = () => {
      let at = -1;
      TECH.forEach((t, i) => { if (document.getElementById(t.id)!.getBoundingClientRect().top < window.innerHeight * 0.5) at = i; });
      setNear(at);
    };
    read();
    window.addEventListener("scroll", read, { passive: true });
    window.addEventListener("resize", read);
    return () => { window.removeEventListener("scroll", read); window.removeEventListener("resize", read); };
  }, []);

  // On a phone the menu is wider than the screen, so keep the current layer in view.
  useEffect(() => {
    const el = menu.current!, link = el.children[TECH.length - 1 - Math.max(near, 0)] as HTMLElement;
    if (el.scrollWidth > el.clientWidth) el.scrollTo({ left: link.offsetLeft - (el.clientWidth - link.offsetWidth) / 2 });
  }, [near]);

  return (
    <div className="tower">
      <div className="tower-side">
        <div className="pile" ref={host} />
        {/* Listed as they are stacked, so the first layer is at the bottom. */}
        <nav ref={menu} aria-label="Layers">
          {TECH.map((t, i) => ({ t, i })).reverse().map(({ t, i }) => (
            <a key={t.id} href={`#${t.id}`} className={i === layer ? "on" : ""} aria-current={i === near ? "true" : undefined}>{t.name}</a>
          ))}
        </nav>
      </div>

      <div className="tower-text">
        <header>
          <h1>What every job stands on</h1>
          <p className="lead">Five layers let machines that have never met agree on work, and trust the result. Scroll to go through them one at a time. Each has something to try.</p>
        </header>

        {TECH.map(({ id, name, title, text, ask, Screen, facts, list }, i) => (
          <section key={id} id={id} className={`floor-of f-${id}${i % 2 ? " odd" : ""}`} aria-label={name}>
            <div className="tile-title">
              <span className="art lart" aria-hidden="true">{CARDS.find((c) => c.id === id)!.art}</span>
              <h2>{title}</h2>
              <p>{text}</p>
            </div>
            <div className="tile-try ink">
              <p className="ask-line">{ask}</p>
              <Screen />
            </div>
            <div className="tile-fact a"><strong>{facts[0][0]}</strong><p>{facts[0][1]}</p></div>
            <div className="tile-fact b"><strong>{facts[1][0]}</strong><p>{facts[1][1]}</p></div>
            <div className="tile-list">
              <h3>{list.head}</h3>
              <dl>{list.items.map(([what, state]) => <div key={what}><dt>{what}</dt><dd>{state}</dd></div>)}</dl>
            </div>
            <div className="tile-fact c"><strong>{facts[2][0]}</strong><p>{facts[2][1]}</p></div>
          </section>
        ))}

        <section className="above" aria-label="Planned">
          <h2>Two more layers are planned</h2>
          <div>
            <a href="/whitepaper/#next"><strong>A chain of our own</strong><p>Records kept by independent nodes, so that no single company can change them. That includes us.</p></a>
            <a href="/whitepaper/#next"><strong>AI on watch</strong><p>Models that look for trouble in traffic and transactions. They raise a flag, and people decide.</p></a>
          </div>
        </section>
      </div>
    </div>
  );
}
