import { useEffect, useRef, useState } from "react";
import { seedAgents } from "@/data/seed";
import { MachineIcon } from "@/brand/Machines";
import type { RobotId } from "./three/robots";
import type { Lineup } from "./three/lineup";

const NEEDS: { say: string; cap: string; id: RobotId }[] = [
  { say: "deliver a package", cap: "package", id: "kite" },
  { say: "survey from the air", cap: "aerial", id: "nimbus" },
  { say: "move a pallet", cap: "pallet", id: "atlas" },
  { say: "assemble a part", cap: "assemble", id: "forge" },
  { say: "haul a load by road", cap: "haul", id: "harbor" },
  { say: "clean a floor", cap: "scrub", id: "sable" },
  { say: "weed a field", cap: "weed", id: "juno" },
  { say: "inspect a hull", cap: "hull-check", id: "reef" },
];

export function Discover() {
  const [need, setNeed] = useState(NEEDS[0]);
  const [flat, setFlat] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const lineup = useRef<Lineup | null>(null);
  const wanted = useRef<RobotId>(NEEDS[0].id);
  const agent = seedAgents.find((a) => a.id === need.id)!;

  // The scene is only built once the section is close.
  useEffect(() => {
    let gone = false;
    const near = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      near.disconnect();
      import("./three/lineup")
        .then(({ createLineup }) => { if (!gone && host.current) lineup.current = createLineup(host.current, wanted.current); })
        .catch(() => { if (!gone) setFlat(true); });
    }, { rootMargin: "1400px" });
    near.observe(host.current!);
    return () => { gone = true; near.disconnect(); lineup.current?.dispose(); lineup.current = null; };
  }, []);

  // A link such as /#find-kite brings that machine forward.
  useEffect(() => {
    const find = () => {
      const next = NEEDS.find((n) => location.hash === `#find-${n.id}`);
      if (!next) return;
      choose(next);
      document.getElementById("discover")!.scrollIntoView();
      history.replaceState(null, "", location.pathname);
    };
    find();
    window.addEventListener("hashchange", find);
    return () => window.removeEventListener("hashchange", find);
  }, []);

  function choose(next: (typeof NEEDS)[number]) {
    setNeed(next);
    wanted.current = next.id;
    lineup.current?.choose(next.id);
  }

  return (
    <div className="finder">
      <div className="turntable" ref={host}>{flat ? <MachineIcon agent={agent} size={340} /> : null}</div>
      <div className="ask">
        <h2>I need a machine that can</h2>
        <div role="group" aria-label="What the machine should do">
          {NEEDS.map((n) => (
            <button key={n.cap} type="button" aria-pressed={n === need} onClick={() => choose(n)}>{n.say}</button>
          ))}
        </div>
      </div>
      <div className="answer" role="status">
        <strong>{agent.name}</strong>
        <p>{agent.role}, made by {agent.maker}</p>
        <p>Listed for {agent.capabilities.join(", ")}</p>
      </div>
    </div>
  );
}
