import type { LedgerEntry } from "@/types";

interface LedgerProps {
  entries: LedgerEntry[];
}

const pi = (n: number) => `${+n.toFixed(7)} Pi`;

export function Ledger({ entries }: LedgerProps) {
  if (entries.length === 0) {
    return <p className="empty">Nothing here yet. Finished and paid jobs are listed here.</p>;
  }

  return (
    <ul className="ledger">
      {entries.map((r) => (
        <li key={r.id}>
          <span>
            {r.text}
            <time dateTime={new Date(r.at).toISOString()}>
              {new Date(r.at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}
            </time>
            {r.splits?.length ? (
              <small>
                {r.splits.map((s) => `${s.label} ${pi(s.pi)}`).join(" · ")}
              </small>
            ) : null}
            {r.simulated ? <small className="sim-flag">Simulated. No Pi moved.</small> : null}
            {r.txid ? <small title={r.txid}>Pi transaction {r.txid.length > 16 ? `${r.txid.slice(0, 8)}…${r.txid.slice(-6)}` : r.txid}</small> : null}
          </span>
          <strong>{r.pi.toFixed(2)} Pi</strong>
        </li>
      ))}
    </ul>
  );
}
