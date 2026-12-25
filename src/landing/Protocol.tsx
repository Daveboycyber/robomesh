import { Loud } from "@/brand/Loud";
import { useEffect, useRef, useState } from "react";
import nodeCode from "../../examples/small-agent.mjs?raw";
import pythonCode from "../../examples/small_agent.py?raw";
import { GITHUB } from "@/pages/Shell";

/* The files shown are the real ones in examples/, and tests/small-agents.test.mjs runs them. */
const FILES = [
  { name: "Node.js", file: "small-agent.mjs", run: "node small-agent.mjs", lines: nodeCode.trimEnd().split("\n") },
  { name: "Python", file: "small_agent.py", run: "python3 small_agent.py", lines: pythonCode.trimEnd().split("\n") },
];
const STEPS = [
  { ask: "Who are you?", gets: "GET /", gives: '{ "name": "Scout-1", "role": "Inspection robot", … }' },
  { ask: "What would you charge?", gets: '{ "type": "bid", "task": { "offer": 0.80, … } }', gives: '{ "amount": 0.68, "eta": "5 min" }' },
  { ask: "You have the job", gets: '{ "type": "award", "task": { "amount": 0.68, … } }', gives: '{ "ok": true }' },
];

/** The lines that answer a message: from its numbered comment to the next gap. */
function linesFor(lines: string[], step: number) {
  const from = lines.findIndex((l) => new RegExp(`^\\s*(//|#) ${step + 1}\\. `).test(l));
  let to = from;
  while (lines[to + 1]?.trim() && lines[to + 1] !== "}") to++;
  return [from, to];
}

const TOKENS = /((?:\/\/|#) .*$)|("(?:[^"\\]|\\.)*")|\b(import|from|const|let|function|async|await|for|of|if|return|try|catch|def|class|not|is|and|except|as|else|in|print)\b|\b(\d+(?:\.\d+)?|true|false|null|True|False|None)\b/g;

function Line({ text }: { text: string }) {
  const out = [];
  let at = 0;
  for (const m of text.matchAll(TOKENS)) {
    if (m.index > at) out.push(text.slice(at, m.index));
    out.push(<span key={m.index} className={m[1] ? "t-note" : m[2] ? "t-str" : m[3] ? "t-key" : "t-num"}>{m[0]}</span>);
    at = m.index + m[0].length;
  }
  out.push(text.slice(at));
  return <>{out}{"\n"}</>;
}

export function Protocol() {
  const [tab, setTab] = useState(0);
  const [step, setStep] = useState(0);
  const [copied, setCopied] = useState("");
  const code = useRef<HTMLPreElement>(null);
  const file = FILES[tab];
  const [from, to] = linesFor(file.lines, step);

  // Bring the lines for this message to the middle, without moving the page.
  useEffect(() => {
    const box = code.current!, first = box.querySelector<HTMLElement>(".hit");
    if (!first) return;
    const smooth = !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.scrollTo({ top: first.offsetTop - box.clientHeight * 0.3, left: 0, behavior: smooth ? "smooth" : "instant" });
  }, [tab, step]);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(""), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(file.lines.join("\n") + "\n");
      setCopied("Copied");
    } catch {
      setCopied("Could not copy");
    }
  }

  return (
    <div className="hello">
      <div className="hello-head">
        <h2><Loud>{"Connect *your own* robot or agent"}</Loud></h2>
        <p>This is all of it. One file that answers three messages, with nothing to install. Your robot keeps its own code and sets its own prices.</p>
      </div>

      <div className="editor ink">
        <div className="editor-bar">
          <div role="group" aria-label="Language">
            {FILES.map((f, i) => <button key={f.name} type="button" aria-pressed={i === tab} onClick={() => setTab(i)}>{f.name}</button>)}
          </div>
          <code>{file.file}</code>
          <button type="button" className="copy" onClick={() => void copy()}><span role="status">{copied || "Copy code"}</span></button>
        </div>

        <div className="editor-body">
          <ol>
            {STEPS.map((s, i) => (
              <li key={s.ask}><button type="button" aria-pressed={i === step} onClick={() => setStep(i)}><i>{i + 1}</i>{s.ask}</button></li>
            ))}
          </ol>
          <pre ref={code} tabIndex={0} aria-label={`${file.name} code`}><code>
            {file.lines.map((text, i) => <span key={i} className={i >= from && i <= to ? "ln hit" : "ln"}><Line text={text} /></span>)}
          </code></pre>
        </div>

        <div className="editor-run" key={step}>
          <p><span>RoboMesh sends</span><code>{STEPS[step].gets}</code></p>
          <p><span>Your robot answers</span><code>{STEPS[step].gives}</code></p>
        </div>
      </div>

      <p className="hello-foot">
        <span>Run <code>{file.run}</code>, then add <code>http://localhost:4000</code> in the app under Robots.</span>
        <a className="text-link" href={`${GITHUB}#connect-your-own-robot-or-agent`} target="_blank" rel="noreferrer">Read the full guide</a>
      </p>
    </div>
  );
}
