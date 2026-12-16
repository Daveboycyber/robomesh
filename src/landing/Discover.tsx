import { useState } from "react";
import { seedAgents } from "@/data/seed";
import { MachineIcon } from "@/brand/Machines";

const CAPS = ["aerial", "pallet", "package", "assemble", "heavy-lift"];

export function Discover() {
  const [cap, setCap] = useState("package");
  return (
    <div className="discover">
      <div className="chips" role="group" aria-label="Filter agents by capability">
        {CAPS.map((c) => (
          <button key={c} type="button" className="chip" aria-pressed={c === cap} onClick={() => setCap(c)}>
            {c}
          </button>
        ))}
      </div>
      <ul className="lineup">
        {seedAgents.map((a) => (
          <li key={a.id} className={a.capabilities.includes(cap) ? "match" : "dim"}>
            <MachineIcon agent={a} size={168} />
            <strong>{a.name}</strong>
            <span>{a.role}</span>
            <span>Made by {a.maker}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
