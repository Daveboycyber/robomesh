/* The five technologies as moving pictures, for the menu. Each has its own shape and does its own job. */

const rings = [14, 24, 34, 44, 54, 64, 74];

export const CARDS = [
  {
    id: "connect", name: "Connect",
    art: (
      <svg viewBox="0 0 300 110" preserveAspectRatio="xMaxYMid slice">
        <path className="wire" d="M-10 78C40 78 50 40 104 40" /><path className="wire" d="M310 30C262 30 258 40 214 40" />
        <g className="plug"><rect x="96" y="18" width="46" height="44" rx="12" /><path className="pin" d="M142 31h18M142 49h18" /></g>
        <g className="socket"><rect x="170" y="14" width="50" height="52" rx="14" /><path className="slit" d="M170 31h16M170 49h16" /></g>
        <g className="flash"><path d="M165 4v-14M150 8l-8-10M180 8l8-10M165 76v14M150 72l-8 10M180 72l8 10" /></g>
      </svg>
    ),
  },
  {
    id: "identity", name: "Identity",
    art: (
      <svg viewBox="0 0 160 160" preserveAspectRatio="xMaxYMin meet">
        {rings.map((r, i) => (
          <circle key={r} className="print" cx="80" cy="80" r={r} pathLength="100" style={{ strokeDasharray: `${58 + (i * 17) % 30} ${100 - (58 + (i * 17) % 30)}`, animationDuration: `${7 + i * 2.2}s`, animationDirection: i % 2 ? "reverse" : "normal" }} />
        ))}
        <path className="scan" d="M-4 80h168" />
      </svg>
    ),
  },
  {
    id: "bidding", name: "Bidding",
    art: (
      <svg viewBox="0 0 160 130" preserveAspectRatio="xMaxYMax meet">
        {[0, 1, 2, 3, 4].map((i) => <rect key={i} className="price" x={6 + i * 31} y="8" width="24" height="122" rx="8" style={{ animationDelay: `${i * 0.16}s` }} />)}
        <path className="fall" d="M8 18l31 20 31-8 31 34 31 14" />
      </svg>
    ),
  },
  {
    id: "escrow", name: "Escrow",
    art: (
      <svg viewBox="0 0 170 170" preserveAspectRatio="xMaxYMid meet">
        <g className="dial"><circle className="rim" cx="85" cy="85" r="70" /><path className="bolt" d="M85 6v22M85 142v22M6 85h22M142 85h22M29 29l16 16M125 125l16 16M141 29l-16 16M45 125l-16 16" /></g>
        <g className="coin"><circle cx="85" cy="85" r="42" /><text x="85" y="94" textAnchor="middle">0.82</text></g>
      </svg>
    ),
  },
  {
    id: "teamwork", name: "Teamwork",
    art: (
      <svg viewBox="0 0 170 150" preserveAspectRatio="xMaxYMin meet">
        <g className="orbit">
          <path className="bond" d="M85 75L85 17M85 75L140 93M85 75L51 122M85 75L30 57M85 17L140 93L51 122L30 57Z" />
          <circle className="mate" cx="85" cy="17" r="13" /><circle className="mate b" cx="140" cy="93" r="13" /><circle className="mate c" cx="51" cy="122" r="13" /><circle className="mate d" cx="30" cy="57" r="13" />
        </g>
        <circle className="boss" cx="85" cy="75" r="23" /><path className="eyes" d="M78 70v9M92 70v9" />
      </svg>
    ),
  },
];

export function LayerCards() {
  return (
    <ul className="lc">
      {CARDS.map(({ id, name, art }) => (
        <li key={id} className={`lc-${id}`}><a href={`/technology/#${id}`}><span className="art lart" aria-hidden="true">{art}</span><strong>{name}</strong></a></li>
      ))}
    </ul>
  );
}
