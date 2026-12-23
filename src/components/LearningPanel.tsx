
export interface LearningSample {
  id: string;
  taskId: string;
  title: string;
  needs: string | null;
  agentId: string;
  summary: string;
  telemetry?: string;
  outputHash?: string;
  digest: string;
  at: number;
}

/** Training samples from signed agent reports. */
export function LearningPanel({ samples }: { samples: LearningSample[] }) {
  if (!samples.length) return null;
  return (
    <section className="learning" aria-label="Learning samples">
      <h2>Learning</h2>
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
