import { useState } from "react";
import { seedAgents } from "@/data/seed";
import { MachineIcon } from "@/brand/Machines";

const OFFER = 1.2;
const START = [
  { id: "kite", amount: 0.9, eta: 6 },
  { id: "atlas", amount: 1.02, eta: 4 },
  { id: "harbor", amount: 1.14, eta: 9 },
];
const MAX_ROUND = 5;

export function Negotiate() {
  const [round, setRound] = useState(1);
  const [bids, setBids] = useState(START);
  const [won, setWon] = useState<string | null>(null);
  const name = (id: string) => seedAgents.find((a) => a.id === id)!;

  function better() {
    setRound((r) => r + 1);
    setBids((prev) => prev.map((b, i) => ({
      ...b,
      amount: +(b.amount * (1 - (0.08 + i * 0.02 + Math.random() * 0.03))).toFixed(2),
      eta: Math.max(2, b.eta - 1),
    })));
  }
  function restart() { setRound(1); setBids(START); setWon(null); }

  const winner = bids.find((b) => b.id === won);
  return (
    <div className="window ink">
      <header>
        <strong>Carry parcel 12 to the gate</strong>
        <span>{winner ? "Awarded" : `Round ${round} of ${MAX_ROUND}`}</span>
      </header>
      <ul>
        {bids.map((b) => (
          <li key={b.id} className={won && won !== b.id ? "dim" : ""}>
            <MachineIcon agent={name(b.id)} size={52} />
            <div className="bid-main">
              <div className="bid-line">
                <strong>{name(b.id).name}</strong>
                <span>{b.amount.toFixed(2)} Pi, {b.eta} min</span>
              </div>
              <div className="bar"><i style={{ width: `${(b.amount / OFFER) * 100}%` }} /></div>
            </div>
            <button type="button" className="btn small" disabled={!!won} onClick={() => setWon(b.id)}>
              {won === b.id ? "Won" : "Award"}
            </button>
          </li>
        ))}
      </ul>
      <footer>
        <p role="status">
          {winner
            ? `${name(winner.id).name} takes the job at ${winner.amount.toFixed(2)} Pi.`
            : `You offered up to ${OFFER.toFixed(2)} Pi.`}
        </p>
        {winner ? (
          <button type="button" className="btn" onClick={restart}>Start again</button>
        ) : (
          <button type="button" className="btn" onClick={better} disabled={round >= MAX_ROUND}>
            Request better terms
          </button>
        )}
      </footer>
    </div>
  );
}
