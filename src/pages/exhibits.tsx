import { useEffect, useRef, useState } from "react";
import { bidValue, split } from "@/lib/technology";

/* One dark screen per technology. Each runs the real rule, on made-up jobs. */

/** A 3D picture lit for a dark panel: black parts are lifted to grey so they show. */
type Model = "kite" | "atlas" | "harbor" | "forge" | "nimbus" | "turtlebot4" | "agent" | "mesh";
const picture = (model: Model) => `/robots/dark/${model}.webp`;
const Model3D = ({ of, size }: { of: Model; size: number }) =>
  <img className="model3d" src={picture(of)} alt="" width={size} height={size} decoding="async" />;

const pi = (n: number) => `${n.toFixed(n && Math.abs(n * 100 - Math.round(n * 100)) > 1e-6 ? 4 : 2)} Pi`;

function Pick<T extends string>({ label, options, value, set }: { label: string; options: readonly T[]; value: NoInfer<T>; set: (v: NoInfer<T>) => void }) {
  return (
    <div className="pick" role="group" aria-label={label}>
      {options.map((o) => <button key={o} type="button" aria-pressed={o === value} onClick={() => set(o)}>{o}</button>)}
    </div>
  );
}

/* 1. Connect */
const ROUTES = {
  "ROS 2": { model: "turtlebot4", name: "A Nav2 robot", via: "ROS 2 connector", does: "Turns the job into a navigation goal, sent through rosbridge.", state: "Checked in simulators" },
  PX4: { model: "nimbus", name: "A PX4 drone", via: "PX4 connector", does: "Turns the job into a flight, flown through MAVSDK.", state: "Checked in simulators" },
  A2A: { model: "agent", name: "A software agent", via: "A2A bridge", does: "Passes the job on as an Agent2Agent message, version 1.0 or 0.3.", state: "Checked with a sample agent" },
  "Your own": { model: "forge", name: "Anything else", via: "Three messages", does: "Answer them from one web address. The example is a single file.", state: "Open protocol" },
} as const;

export function ConnectScreen() {
  const [at, setAt] = useState<keyof typeof ROUTES>("ROS 2");
  const r = ROUTES[at];
  // Have every picture ready, so changing the choice never shows a gap.
  useEffect(() => { Object.values(ROUTES).forEach((route) => { new Image().src = picture(route.model); }); }, []);
  return (
    <>
      <Pick label="Kind of machine" options={Object.keys(ROUTES) as (keyof typeof ROUTES)[]} value={at} set={setAt} />
      <div className="route" key={at}>
        <figure><Model3D of={r.model} size={200} /><figcaption>{r.name}</figcaption></figure>
        <i aria-hidden="true"><b /><b /><b /></i>
        <div className="via"><strong>{r.via}</strong><p>{r.does}</p></div>
        <i aria-hidden="true"><b /><b /><b /></i>
        <figure><Model3D of="mesh" size={200} /><figcaption>The mesh</figcaption></figure>
      </div>
      <p className="note">{r.state}</p>
    </>
  );
}

/* 2. Identity: a real Ed25519 signature, made and checked in the browser. */
const b64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const bodyOf = (amount: number) => `{"taskId":"t14","amount":${amount.toFixed(2)}}`;

async function message(amount: number, t: number) {
  const digest = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(bodyOf(amount))));
  return new TextEncoder().encode(["robomesh/1", "POST", "/api/bids", String(t), digest].join("\n"));
}

export function IdentityScreen() {
  const [amount, setAmount] = useState(0.82);
  const [ok, setOk] = useState<boolean | null>(null);
  const [shown, setShown] = useState({ id: "", sig: "" });
  const [broken, setBroken] = useState(false);
  const signed = useRef<{ key: CryptoKey; sig: ArrayBuffer; t: number } | null>(null);

  useEffect(() => {
    let gone = false;
    (async () => {
      const pair = (await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"])) as CryptoKeyPair;
      const t = Date.now();
      const sig = await crypto.subtle.sign("Ed25519", pair.privateKey, await message(0.82, t));
      const id = b64(await crypto.subtle.exportKey("raw", pair.publicKey));
      if (gone) return;
      signed.current = { key: pair.publicKey, sig, t };
      setShown({ id, sig: b64(sig) });
      setOk(true);
    })().catch(() => { if (!gone) setBroken(true); });
    return () => { gone = true; };
  }, []);

  async function change(next: number) {
    setAmount(next);
    const s = signed.current;
    if (!s) return;
    const good = await crypto.subtle.verify("Ed25519", s.key, s.sig, await message(next, s.t));
    setOk(good);
  }

  if (broken) return <p className="note">This browser cannot run the signature check. On the mesh, the server does it for every call from a signed agent.</p>;
  return (
    <div className="two">
      <div className="ctrl">
        <h3>Try to change a signed bid</h3>
        <p>Kite-3 signed a bid of 0.82 Pi with its own key. Move the price and see if the mesh still believes it.</p>
        <label htmlFor="forge">Bid on the wire <output>{amount.toFixed(2)} Pi</output></label>
        <input id="forge" type="range" min="0.4" max="1.2" step="0.01" value={amount} onChange={(e) => void change(Number(e.target.value))} />
        <button type="button" className="btn" disabled={amount === 0.82} onClick={() => void change(0.82)}>Put it back</button>
      </div>
      <div className={`verdict ${ok === false ? "bad" : "good"}`}>
        <strong role="status">{ok === null ? "Signing" : ok ? "Accepted" : "Rejected"}</strong>
        <dl>
          <div><dt>Agent key</dt><dd>{shown.id}</dd></div>
          <div><dt>Body</dt><dd>{bodyOf(amount)}</dd></div>
          <div><dt>Signature</dt><dd>{shown.sig}</dd></div>
        </dl>
        <p>A real Ed25519 check, running in your browser with a key made just now.</p>
      </div>
    </div>
  );
}

/* 3. Bidding */
const BIDDERS = [
  { name: "Atlas-7", model: "atlas", price: 0.8, score: 40 },
  { name: "Kite-3", model: "kite", price: 0.9, score: 90 },
  { name: "Harbor", model: "harbor", price: 1.05, score: 75 },
] as const;

export function BiddingScreen() {
  const [scores, setScores] = useState<Record<string, number>>(Object.fromEntries(BIDDERS.map((b) => [b.name, b.score])));
  const ranked = BIDDERS.map((b) => ({ ...b, score: scores[b.name], value: bidValue(b.price, scores[b.name]) })).sort((a, b) => a.value - b.value);
  const best = ranked[0], cheapest = Math.min(...BIDDERS.map((b) => b.price));
  return (
    <div className="two">
      <div className="ctrl">
        <h3>Change a robot's record</h3>
        <p>The score is how often it finishes the work it wins, less the disputes it loses.</p>
        {BIDDERS.map((b) => (
          <div key={b.name}>
            <label htmlFor={`score-${b.name}`}>{b.name}, asks {b.price.toFixed(2)} Pi <output>{scores[b.name]}</output></label>
            <input id={`score-${b.name}`} type="range" min="0" max="100" value={scores[b.name]}
              onChange={(e) => setScores({ ...scores, [b.name]: Number(e.target.value) })} />
          </div>
        ))}
      </div>
      <div>
        <ol className="rank">
          {ranked.map((b, i) => (
            <li key={b.name} className={i === 0 ? "first" : ""}>
              <Model3D of={b.model} size={68} />
              <strong>{b.name}</strong>
              <span>{b.price.toFixed(2)} Pi</span>
              <em>{b.value.toFixed(2)}</em>
            </li>
          ))}
        </ol>
        <p className="note" role="status">
          {best.name} ranks first{best.price > cheapest ? ", though it is not the cheapest" : ""}. The number is price divided by trust, and lower is better. You still choose who wins.
        </p>
      </div>
    </div>
  );
}

/* 4. Escrow */
const HELD = 0.82;
const ENDINGS = {
  "Work accepted": { refund: 0, why: "The operator accepts, or a day passes with no dispute." },
  "Half refunded": { refund: 0.41, why: "The operator disputes and asks for half back. The agent accepts, or does not answer in time." },
  "No report": { refund: HELD, why: "The agent never sends its signed report, so all of it is owed back." },
} as const;

export function EscrowScreen() {
  const [end, setEnd] = useState<keyof typeof ENDINGS>("Work accepted");
  const { refund, why } = ENDINGS[end];
  const s = split(HELD, refund);
  const rows = [["Robot's owner", s.owner, "hot"], ["Operator", s.refund, "light"], ["RoboMesh fee", s.fee, "mid"]] as const;
  return (
    <>
      <Pick label="How the job ends" options={Object.keys(ENDINGS) as (keyof typeof ENDINGS)[]} value={end} set={setEnd} />
      <div className="two">
        <div className="vault"><span>Held for the job</span><strong>{HELD.toFixed(2)}<small> Pi</small></strong><p role="status">{why}</p></div>
        <ul className="flows">
          {rows.map(([who, amount, tone]) => (
            <li key={who}>
              <div><span>{who}</span><strong>{pi(amount)}</strong></div>
              <i><b className={tone} style={{ width: `${(amount / HELD) * 100}%` }} /></i>
            </li>
          ))}
        </ul>
      </div>
      <p className="note">Built and tested in code. Real payments and payouts stay off until our wallet is approved.</p>
    </>
  );
}

/* 5. Teamwork */
const JOB = 0.82;
const HELP = [
  { what: "Scan the route", who: "Nimbus", model: "nimbus", offer: 0.2 },
  { what: "Open the crate", who: "Forge", model: "forge", offer: 0.3 },
  { what: "Lift it off the truck", who: "Harbor", model: "harbor", offer: 0.4 },
] as const;

export function TeamScreen() {
  const [hired, setHired] = useState<string[]>(["Nimbus"]);
  const [refused, setRefused] = useState("");
  const spent = HELP.filter((h) => hired.includes(h.who)).reduce((sum, h) => sum + h.offer, 0);

  function toggle(h: (typeof HELP)[number]) {
    if (hired.includes(h.who)) { setHired(hired.filter((w) => w !== h.who)); setRefused(""); return; }
    if (spent + h.offer > JOB + 0.001) {
      setRefused(`Refused. ${h.who} would cost ${h.offer.toFixed(2)} Pi, and only ${(JOB - spent).toFixed(2)} Pi of the job is left.`);
      return;
    }
    setRefused("");
    setHired([...hired, h.who]);
  }
  return (
    <div className="two">
      <div className="lead-bot">
        <Model3D of="kite" size={200} />
        <h3>Kite-3 won a job for {JOB.toFixed(2)} Pi</h3>
        <p role="status">{refused || (hired.length ? `It has offered ${spent.toFixed(2)} Pi to others and has ${(JOB - spent).toFixed(2)} Pi left.` : "It is doing all of the work itself.")}</p>
        <i className="budget"><b style={{ width: `${(spent / JOB) * 100}%` }} /></i>
      </div>
      <ul className="help">
        {HELP.map((h) => (
          <li key={h.who} className={hired.includes(h.who) ? "on" : ""}>
            <Model3D of={h.model} size={68} />
            <div><strong>{h.what}</strong><span>{h.who}, {h.offer.toFixed(2)} Pi</span></div>
            <button type="button" className="btn small" aria-label={`${hired.includes(h.who) ? "Remove" : "Hire"} ${h.who}`} onClick={() => toggle(h)}>{hired.includes(h.who) ? "Remove" : "Hire"}</button>
          </li>
        ))}
      </ul>
    </div>
  );
}
