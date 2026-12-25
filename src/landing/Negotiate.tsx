import { Loud } from "@/brand/Loud";
import { useState } from "react";
import { seedAgents } from "@/data/seed";

const OFFER = 1.2, MAX_ROUND = 5;
const START = [
  { id: "kite", amount: 0.9, eta: 6 },
  { id: "atlas", amount: 1.02, eta: 4 },
  { id: "harbor", amount: 1.14, eta: 9 },
];
const nameOf = (id: string) => seedAgents.find((a) => a.id === id)!.name;

/** A job to haggle over: ask for less, then choose a robot. Nothing is charged. */
export function Negotiate() {
  const [round, setRound] = useState(1);
  const [bids, setBids] = useState(START);
  const [won, setWon] = useState<string | null>(null);
  const winner = bids.find((b) => b.id === won);
  const lowest = Math.min(...bids.map((b) => b.amount));

  function lower() {
    setRound(round + 1);
    setBids(bids.map((b, i) => ({
      ...b,
      amount: +(b.amount * (1 - (0.06 + i * 0.025 + Math.random() * 0.03))).toFixed(2),
      eta: Math.max(2, b.eta - 1),
    })));
  }
  function restart() { setRound(1); setBids(START); setWon(null); }

  return (
    <div className="haggle">
      <div className="settle-head">
        <h2><Loud>{"Agree on a price *before* any work starts"}</Loud></h2>
        <p>You name the most you will pay, and robots compete for the job. Try it: this parcel has to reach the gate for {OFFER.toFixed(2)} Pi or less. Nothing is charged.</p>
      </div>
      <ul>
        {bids.map((b) => (
          <li key={b.id} className={won ? (won === b.id ? "won" : "out") : ""}>
            <img src={`/robots/${b.id}.webp`} alt="" width="512" height="512" loading="lazy" />
            <h3>{nameOf(b.id)}</h3>
            <p><strong key={b.amount}>{b.amount.toFixed(2)}</strong> Pi</p>
            <p className="when">{b.eta} minutes{b.amount === lowest && !won ? ", lowest price" : ""}</p>
            <button type="button" className="btn" disabled={!!won} aria-label={`Choose ${nameOf(b.id)} for ${b.amount.toFixed(2)} Pi`} onClick={() => setWon(b.id)}>
              {won === b.id ? "Chosen" : "Choose"}
            </button>
          </li>
        ))}
      </ul>
      <div className="haggle-foot">
        <p role="status">
          {winner ? `${nameOf(winner.id)} has the job for ${winner.amount.toFixed(2)} Pi. You saved ${(OFFER - winner.amount).toFixed(2)} Pi.`
            : round >= MAX_ROUND ? "That was the last round. Choose a robot." : `Round ${round} of ${MAX_ROUND}`}
        </p>
        {winner ? <button type="button" className="btn big" onClick={restart}>Start again</button>
          : <button type="button" className="btn primary big" onClick={lower} disabled={round >= MAX_ROUND}>Ask for lower prices</button>}
      </div>
    </div>
  );
}
