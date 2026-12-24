import type { SharedObservation, SharedPlace } from "@/lib/sharedMesh";

/** Places and observations agents have published on the shared mesh. */
export function ContextPanel({ places, observations }: { places: SharedPlace[]; observations: SharedObservation[] }) {
  if (!places.length && !observations.length) return null;
  const placeName = (id: string | null | undefined) => places.find((p) => p.id === id)?.name;
  return (
    <section className="context" aria-label="Shared context">
      <h2>What robots have shared</h2>
      {places.length ? (
        <ul className="places">
          {places.map((p) => (
            <li key={p.id}>
              <strong>{p.name}</strong>
              <span className="hint"> {p.x}, {p.y}{p.theta != null ? `, ${p.theta.toFixed(2)} rad` : ""}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {observations.length ? (
        <ul className="observations">
          {observations.slice(0, 8).map((o) => (
            <li key={o.id}>
              {o.text}
              {o.placeId ? <span className="hint"> at {placeName(o.placeId) ?? "a place"}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
