import type { ReactNode } from "react";

/* Small pieces the whitepaper is set with. Formulas are MathML, which browsers draw and print by themselves. */
export const v = (name: string) => `<mi>${name}</mi>`;
export const n = (value: string | number) => `<mn>${value}</mn>`;
export const o = (sign: string) => `<mo>${sign}</mo>`;
export const t = (words: string) => `<mtext>${words}</mtext>`;
export const sub = (a: string, b: string) => `<msub><mrow>${a}</mrow><mrow>${b}</mrow></msub>`;
export const sup = (a: string, b: string) => `<msup><mrow>${a}</mrow><mrow>${b}</mrow></msup>`;
export const frac = (a: string, b: string) => `<mfrac><mrow>${a}</mrow><mrow>${b}</mrow></mfrac>`;

/** A numbered formula. `parts` only ever come from the helpers above. */
export function Formula({ id, say, parts }: { id: number; say: string; parts: string[] }) {
  return (
    <div className="formula" role="math" aria-label={say}>
      <span dangerouslySetInnerHTML={{ __html: `<math display="block"><mrow>${parts.join("")}</mrow></math>` }} />
      <b>({id})</b>
    </div>
  );
}

export function Table({ caption, head, rows }: { caption: string; head: string[]; rows: ReactNode[][] }) {
  return (
    <figure className="tablewrap">
      <figcaption>{caption}</figcaption>
      <table>
        <thead><tr>{head.map((h) => <th key={h}>{h}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
      </table>
    </figure>
  );
}

/** Figure 1: the two layers, and what each is responsible for. */
export function LayersFigure() {
  const bands: [string, string, string[]][] = [
    ["Machines and software", "side", ["ROS 2 robots", "PX4 drones", "A2A agents", "Any web address"]],
    ["Coordination layer", "hot", ["Registry", "Matching", "Negotiation", "Signed award", "Signed report", "Records"]],
    ["Settlement layer", "dark", ["Payment lock", "Escrow", "Dispute window", "Split", "Payout queue"]],
    ["Pi Network", "side", ["Sign-in", "Wallet approval", "Transactions"]],
  ];
  return (
    <figure className="fig">
      <div className="bands">
        {bands.map(([name, tone, items]) => <div key={name} className={tone}><strong>{name}</strong><ul>{items.map((x) => <li key={x}>{x}</li>)}</ul></div>)}
      </div>
      <figcaption>Figure 1. Coordination decides who does the work and at what price. Settlement decides where the money goes. Each can be read, tested and changed on its own.</figcaption>
    </figure>
  );
}

/** Figure 2: the life of a task. */
export function StatesFigure() {
  const box = (x: number, y: number, name: string, end = "") => (
    <g className={end}><rect x={x} y={y} width="112" height="42" rx="12" /><text x={x + 56} y={y + 27} textAnchor="middle">{name}</text></g>
  );
  return (
    <figure className="fig">
      <div className="fig-scroll">
        <svg viewBox="0 0 720 232" role="img" aria-label="A task goes from open to working to verified to settled. It can be cancelled while open, given back while working, and disputed once verified. A dispute ends as settled or refunded.">
          <defs><marker id="tip" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" /></marker></defs>
          <g className="lines">
            <path d="M118 51H196" /><path d="M314 51H396" /><path d="M514 51H596" /><path d="M456 74V168" />
            <path d="M514 184C560 184 640 150 652 78" /><path d="M514 198H596" /><path d="M60 74V168" />
            <path d="M256 74C250 126 130 128 84 78" />
          </g>
          {box(4, 30, "open")}{box(200, 30, "working")}{box(400, 30, "verified")}{box(600, 30, "settled", "good")}
          {box(4, 172, "cancelled", "end")}{box(400, 172, "disputed")}{box(600, 172, "refunded", "end")}
          <g className="notes">
            <text x="157" y="40" textAnchor="middle">award</text><text x="355" y="40" textAnchor="middle">report</text>
            <text x="556" y="22" textAnchor="middle">accepted, or 24 h</text><text x="466" y="126">dispute</text>
            <text x="178" y="134" textAnchor="middle">given back, unpaid</text><text x="70" y="140">cancel</text>
          </g>
        </svg>
      </div>
      <figcaption>Figure 2. The life of a task. Work that was paid for and then given back, or never reported with a signature, ends as refunded.</figcaption>
    </figure>
  );
}
