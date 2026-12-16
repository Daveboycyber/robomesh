import type { LedgerEntry } from "@/types";

interface LedgerProps {
  entries: LedgerEntry[];
}

export function Ledger({ entries }: LedgerProps) {
  if (entries.length === 0) {
    return <p className="empty">Nothing settled yet. Settled tasks are listed here.</p>;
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
            {r.txid ? <small title={r.txid}>Pi transaction {r.txid.length > 16 ? `${r.txid.slice(0, 8)}…${r.txid.slice(-6)}` : r.txid}</small> : null}
          </span>
          <strong>{r.pi.toFixed(2)} Pi</strong>
        </li>
      ))}
    </ul>
  );
}
