import type { LearningSample } from "@/lib/sharedMesh";

interface Props {
  /** From real agents' signed reports */
  samples: LearningSample[];
  /** From simulated reports, in this browser only */
  simulated: LearningSample[];
  nameOf: (agentId: string) => string;
}

/** Finished jobs kept as examples that robots can learn from. */
export function LearningPanel({ samples, simulated, nameOf }: Props) {
  const all = [...samples.map((s) => ({ ...s, sim: false })), ...simulated.map((s) => ({ ...s, sim: true }))].slice(0, 6);
  return (
    <section className="shared-box" aria-label="Learning samples">
      <h3>Kept for learning</h3>
      <p className="hint">Robots' reports of finished work, kept as examples to learn from.</p>
      {!all.length ? <p className="empty">Nothing yet. A robot's report is added here when it finishes a job.</p> : null}
      <ul>
        {all.map((s) => (
          <li key={s.id}>
            <strong>{s.title}</strong>
            <span>{s.summary}. By {nameOf(s.agentId)}{s.telemetry ? `. ${s.telemetry}` : ""}</span>
            {s.sim ? <em>Simulated</em> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
