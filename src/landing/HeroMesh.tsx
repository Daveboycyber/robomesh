import { useEffect, useState } from "react";
import { seedAgents } from "@/data/seed";
import { Scene, type SceneLink } from "@/brand/Scene";

const PLACES: Record<string, [number, number]> = {
  harbor: [50, 45], atlas: [20, 38], kite: [78, 72], forge: [27, 82], nimbus: [80, 30],
};
const AGENTS = seedAgents.filter((a) => PLACES[a.id]).map((a) => ({ ...a, x: PLACES[a.id][0], y: PLACES[a.id][1] }));

type Step = { name: string; text: string; tags: Record<string, string>; links: SceneLink[] };
const bid = (to: string): SceneLink => ({ from: "harbor", to, kind: "bid" });

const STEPS: Step[] = [
  {
    name: "Post",
    text: "Harbor, a driverless truck, needs crate 14 taken to the gate. It offers up to 1.20 Pi.",
    tags: { harbor: "Offers 1.20 Pi" },
    links: [bid("atlas"), bid("kite"), bid("nimbus"), bid("forge")],
  },
  {
    name: "Bid",
    text: "Two machines that can carry it reply with a price.",
    tags: { harbor: "Offers 1.20 Pi", atlas: "1.02 Pi", kite: "0.90 Pi" },
    links: [bid("atlas"), bid("kite")],
  },
  {
    name: "Negotiate",
    text: "Harbor asks for better terms. Both bids come down.",
    tags: { harbor: "Better terms?", atlas: "0.91 Pi", kite: "0.82 Pi" },
    links: [bid("atlas"), bid("kite")],
  },
  {
    name: "Award",
    text: "Kite-3 wins the job at 0.82 Pi and gets to work.",
    tags: { kite: "Awarded, 0.82 Pi" },
    links: [{ from: "harbor", to: "kite", kind: "won" }],
  },
  {
    name: "Settle",
    text: "The awarded amount, and only that amount, is settled in Pi.",
    tags: { harbor: "Settled", kite: "0.82 Pi" },
    links: [{ from: "harbor", to: "kite", kind: "won" }],
  },
];

export function HeroMesh() {
  const [step, setStep] = useState(1);
  const [playing, setPlaying] = useState(
    () => !window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

  useEffect(() => {
    if (!playing) return;
    const timer = window.setTimeout(() => setStep((s) => (s + 1) % STEPS.length), 3400);
    return () => window.clearTimeout(timer);
  }, [playing, step]);

  const now = STEPS[step];
  const involved = new Set(now.links.flatMap((l) => [l.from, l.to]));

  return (
    <figure className="hero-mesh">
      <Scene
        agents={AGENTS}
        links={now.links}
        label="Five robots negotiating a job on the mesh"
        selectedId="harbor"
        dimmed={(a) => !involved.has(a.id)}
        tag={(a) => (now.tags[a.id] ? <span className="node-tag" key={now.tags[a.id]}>{now.tags[a.id]}</span> : null)}
      />
      <figcaption>
        <div className="steps">
          {STEPS.map((s, i) => (
            <button key={s.name} type="button" aria-pressed={i === step}
              onClick={() => { setPlaying(false); setStep(i); }}>
              {s.name}
            </button>
          ))}
          <button type="button" className="play" onClick={() => setPlaying((v) => !v)}>
            {playing ? "Pause" : "Play"}
          </button>
        </div>
        <p>{now.text}</p>
      </figcaption>
    </figure>
  );
}
