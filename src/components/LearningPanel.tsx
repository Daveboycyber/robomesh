import type { LearningSample } from "@/lib/sharedMesh";

/** Training samples from signed agent reports. */
export function LearningPanel({ samples }: { samples: LearningSample[] }) {
  if (!samples.length) return null;
  return (
    <section className="learning" aria-label="Learning samples">
      <h2>Kept for learning</h2>
      <ul>
        {samples.slice(0, 8).map((s) => (
          <li key={s.id}>
            <strong>{s.title}</strong>
            <span className="hint"> {s.summary}</span>
            {s.telemetry ? <span className="hint"> · {s.telemetry}</span> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
