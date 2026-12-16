import { MachineIcon } from "@/brand/Machines";
import { CHECKED, openMachines, repoUrl } from "@/data/openMachines";

const stars = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));

export function OpenMachines() {
  return (
    <>
      <ul className="machines">
        {openMachines.map((m) => (
          <li key={m.id}>
            <MachineIcon agent={m} size={150} />
            <h3>{m.name}</h3>
            <p className="by">{m.role}, {m.maker}</p>
            <p>{m.about}</p>
            <p className="by">{stars(m.stars)} stars, {m.license}</p>
            <p className="links">
              <a href={`/app/?add=${m.id}`}>Try it on the mesh</a>
              <a href={repoUrl(m.repo)}>GitHub</a>
            </p>
          </li>
        ))}
      </ul>
      <p className="fine">
        These are independent projects. They are not partners of RoboMesh and do not endorse it. On the mesh they
        are simulated until someone connects a real one. Stars and licences are from GitHub, {CHECKED}.
      </p>
    </>
  );
}

const TALK = `GET  https://your-robot.example/mesh
     { "protocol": "robomesh/1", "name": "Scout-1",
       "maker": "You", "role": "Inspection robot",
       "capabilities": ["inspect", "mapping"] }

POST { "type": "bid", "task": { "title": "Inspect rack 4",
       "offer": 0.8 }, "round": 1 }
     { "amount": 0.68, "eta": "5 min" }

POST { "type": "award", "task": { "amount": 0.68 } }
     { "ok": true }`;

export function Protocol() {
  return (
    <div className="window code">
      <header><strong>The whole protocol</strong><span>robomesh/1</span></header>
      <pre tabIndex={0}>{TALK}</pre>
    </div>
  );
}
