import type { SharedObservation, SharedPlace } from "@/lib/sharedMesh";

interface Props {
  /** From real agents on the shared mesh */
  places: SharedPlace[];
  observations: SharedObservation[];
  /** From simulated robots, in this browser only */
  simulated: { places: SharedPlace[]; observations: SharedObservation[] };
  nameOf: (agentId: string) => string;
}

const SHOWN = 6;

/** Places and observations robots have published for each other. */
export function ContextPanel({ places, observations, simulated, nameOf }: Props) {
  const spots = [...places.map((p) => ({ ...p, sim: false })), ...simulated.places.map((p) => ({ ...p, sim: true }))].slice(0, SHOWN);
  const notes = [...observations.map((o) => ({ ...o, sim: false })), ...simulated.observations.map((o) => ({ ...o, sim: true }))].slice(0, SHOWN);
  const placeName = (id: string) => [...places, ...simulated.places].find((p) => p.id === id)?.name ?? "a place";
  const flag = (sim: boolean) => (sim ? <em>Simulated</em> : null);
  return (
    <section className="shared-box" aria-label="Shared context">
      <h3>What robots have shared</h3>
      <p className="hint">Places and findings that any robot on the mesh can use.</p>
      {!spots.length && !notes.length ? <p className="empty">Nothing yet. A robot shares where it is working once it gets a job.</p> : null}
      {spots.length ? (
        <ul className="places">
          {spots.map((p) => (
            <li key={p.id}><strong>{p.name}</strong><span>x {p.x}, y {p.y}{p.theta != null ? `, ${p.theta.toFixed(2)} rad` : ""}. By {nameOf(p.publishedBy)}</span>{flag(p.sim)}</li>
          ))}
        </ul>
      ) : null}
      {notes.length ? (
        <ul>
          {notes.map((o) => (
            <li key={o.id}><strong>{o.text}</strong><span>{o.placeId ? `At ${placeName(o.placeId)}. ` : ""}By {nameOf(o.publishedBy)}</span>{flag(o.sim)}</li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
