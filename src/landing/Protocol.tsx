import { useEffect, useState } from "react";

const ADDRESS = "https://your-robot.example/mesh";
const protocol = "robomesh/1";

/** The three messages of the protocol, as described in the README. */
const CALLS: { name: string; verb: "GET" | "POST"; send?: object; answer: object }[] = [
  {
    name: "Who are you?", verb: "GET",
    answer: { protocol, name: "Scout-1", maker: "You", role: "Inspection robot", capabilities: ["inspect", "mapping"] },
  },
  {
    name: "What would you charge?", verb: "POST",
    send: {
      protocol, type: "bid", round: 1, limit: null, lowestBid: null,
      task: { id: "t1", title: "Inspect rack 4", requester: "Atlas-7", offer: 0.8, needs: "inspect" },
    },
    answer: { amount: 0.68, eta: "5 min" },
  },
  {
    name: "You have the job", verb: "POST",
    send: { protocol, type: "award", task: { id: "t1", title: "Inspect rack 4", amount: 0.68 } },
    answer: { ok: true },
  },
];

const curl = (send?: object) => send
  ? `curl -X POST ${ADDRESS} \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify(send)}'`
  : `curl ${ADDRESS}`;

/** JSON with short objects and lists kept on one line, coloured by kind. */
function Json({ value, label }: { value: object; label: string }) {
  const full = JSON.stringify(value, null, 2);
  const flat = full.replace(/\s*\n\s*/g, " ");
  const text = flat.length <= 40 ? flat : full.replace(/\[\s+([^\]]*?)\s+\]/g, (_, list: string) => `[${list.replace(/\s*\n\s*/g, " ")}]`);
  return (
    <pre tabIndex={0} aria-label={label}>
      {text.split("\n").map((line, i) => (
        <span className="ln" key={i}>
          {line.split(/("[^"]*"(?::)?|-?\d+(?:\.\d+)?|\btrue\b|\bfalse\b|\bnull\b)/).map((part, n) => {
            if (n % 2 === 0) return part;
            if (part.endsWith(":")) return <span key={n}><span className="j-key">{part.slice(0, -1)}</span>:</span>;
            return <span key={n} className={part.startsWith('"') ? "j-str" : "j-num"}>{part}</span>;
          })}
        </span>
      ))}
    </pre>
  );
}

export function Protocol() {
  const [at, setAt] = useState(0);
  const [copied, setCopied] = useState<"yes" | "failed" | null>(null);
  const call = CALLS[at];

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(curl(call.send));
      setCopied("yes");
    } catch {
      setCopied("failed");
    }
  }

  return (
    <div className="window code">
      <header><strong>The whole protocol</strong><span>{protocol}</span></header>
      <div className="api-tabs" role="group" aria-label="Messages">
        {CALLS.map((c, i) => (
          <button key={c.name} type="button" aria-pressed={i === at} onClick={() => { setAt(i); setCopied(null); }}>{c.name}</button>
        ))}
      </div>
      <div className="api-line">
        <span className={`verb ${call.verb.toLowerCase()}`}>{call.verb}</span>
        <code>{ADDRESS}</code>
        <button type="button" className="btn small" onClick={() => void copy()}>
          <span role="status">{copied === "yes" ? "Copied" : copied === "failed" ? "Not copied" : "Copy cURL"}</span>
        </button>
      </div>
      <div className="api-body">
        {call.send ? (
          <>
            <p className="api-part">RoboMesh sends</p>
            <Json value={call.send} label="Request body" />
          </>
        ) : null}
        <p className="api-part">Your robot answers<span className="reply">200 OK</span></p>
        <Json value={call.answer} label="Response body" />
      </div>
    </div>
  );
}
