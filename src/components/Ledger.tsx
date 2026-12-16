import type { LedgerEntry } from "@/types";

interface LedgerProps {
  entries: LedgerEntry[];
}

function shortTx(txid: string): string {
  return txid.length > 12 ? `${txid.slice(0, 6)}…${txid.slice(-4)}` : txid;
}

function formatTime(at: number): string {
  try {
    return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "";
  }
}

export function Ledger({ entries }: LedgerProps) {
  if (entries.length === 0) {
    return <p className="empty">Settlements will appear here.</p>;
  }

  return (
    <div>
      {entries.map((r) => (
        <div className="ledger-row" key={r.id}>
          <div>
            <div style={{ fontSize: 13 }}>{r.text}</div>
            <div className="mono" style={{ marginTop: 2 }}>
              {formatTime(r.at)}
              {r.txid ? ` · tx ${shortTx(r.txid)}` : " · simulated"}
            </div>
          </div>
          <span className="ok">+{r.pi.toFixed(2)} π</span>
        </div>
      ))}
    </div>
  );
}
