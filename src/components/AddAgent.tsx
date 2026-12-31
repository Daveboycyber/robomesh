import { FormEvent, useState } from "react";
import { MachineIcon } from "@/brand/Machines";
import { CHECKED, openMachines, repoUrl, type OpenMachine } from "@/data/openMachines";
import { readAddress, readCard, type Card } from "@/lib/agentLink";
import { DOCS } from "@/pages/Footer";
import type { Agent } from "@/types";

export type NewAgent = Card & Pick<Agent, "look" | "endpoint" | "repo">;
type Way = "connect" | "open" | "manual";

interface Props {
  agents: Agent[];
  onAdd: (agent: NewAgent) => void;
  /** Show the ways to add one straight away */
  open?: boolean;
}

const README = `${DOCS}/connect/web-address`;

const SHARED = `${DOCS}/connect/shared-mesh`;

export function AddAgent({ agents, onAdd, open }: Props) {
  const [way, setWay] = useState<Way | null>(open ? "connect" : null);
  const add = (agent: NewAgent) => { onAdd(agent); setWay(null); };
  const ways: [Way, string][] = [["connect", "Connect yours"], ["open", "Open-source"], ["manual", "Simulate one"]];

  if (!way) {
    return <button type="button" className="btn wide" onClick={() => setWay("connect")}>Add a robot or agent</button>;
  }
  return (
    <div className="add">
      <div className="add-head">
        <h3>Add a robot or agent</h3>
        <button type="button" className="link" onClick={() => setWay(null)}>Close</button>
      </div>
      <div className="chips">
        {ways.map(([id, label]) => (
          <button key={id} type="button" className="chip" aria-pressed={way === id} onClick={() => setWay(id)}>{label}</button>
        ))}
      </div>
      {way === "connect" ? <Connect agents={agents} onAdd={add} /> : null}
      {way === "open" ? <OpenSource agents={agents} onAdd={add} /> : null}
      {way === "manual" ? <Manual agents={agents} onAdd={add} /> : null}
    </div>
  );
}

function Connect({ agents, onAdd }: Props) {
  const [address, setAddress] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e: FormEvent) {
    e.preventDefault();
    const read = readAddress(address);
    if ("error" in read) return setError(read.error);
    if (agents.some((a) => a.endpoint === read.url)) return setError("That agent is already on the mesh.");
    setBusy(true);
    setError("");
    const result = await readCard(read.url);
    setBusy(false);
    if ("error" in result) return setError(result.error);
    onAdd({ ...result.card, endpoint: read.url });
  }
  return (
    <form onSubmit={submit} noValidate>
      <p className="hint">
        A real robot or agent joins with a web address that speaks the RoboMesh protocol. It sets its own prices.{" "}
        <a href={README} target="_blank" rel="noreferrer">How to build one</a>. If it has no web address, it can{" "}
        <a href={SHARED} target="_blank" rel="noreferrer">join the shared mesh</a> instead.
      </p>
      <label className="field">
        Agent address
        <input value={address} onChange={(e) => { setAddress(e.target.value); setError(""); }} inputMode="url"
          autoCapitalize="none" autoCorrect="off" placeholder="http://localhost:4000" aria-invalid={!!error} aria-describedby="address-error" />
      </label>
      <p className="field-error" id="address-error" role="alert">{error}</p>
      <button type="submit" className="btn primary wide" disabled={busy}>{busy ? "Connecting…" : "Connect"}</button>
    </form>
  );
}

function OpenSource({ agents, onAdd }: Props) {
  const toAgent = (m: OpenMachine): NewAgent =>
    ({ name: m.name, maker: m.maker, role: m.role, capabilities: m.capabilities, look: m.look, repo: m.repo });
  return (
    <>
      <p className="hint">
        Simulated agents modelled on real open-source projects. The projects are independent of RoboMesh.
      </p>
      <ul className="open-list">
        {openMachines.map((m) => {
          const added = agents.some((a) => a.repo === m.repo);
          return (
            <li key={m.id}>
              <MachineIcon agent={m} size={60} />
              <div>
                <strong>{m.name}</strong>
                <span>{m.role}, {m.maker}</span>
                <a href={repoUrl(m.repo)} target="_blank" rel="noreferrer">GitHub</a>
              </div>
              <button type="button" className="btn small" disabled={added} onClick={() => onAdd(toAgent(m))}>{added ? "Added" : "Add"}</button>
            </li>
          );
        })}
      </ul>
      <p className="hint">Details checked on {CHECKED}.</p>
    </>
  );
}

function Manual({ agents, onAdd }: Props) {
  const [form, setForm] = useState({ name: "", maker: "", role: "", caps: "" });
  const [error, setError] = useState("");
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setError("");
  };
  function submit(e: FormEvent) {
    e.preventDefault();
    const name = form.name.trim(), maker = form.maker.trim(), role = form.role.trim();
    if (!name || !maker || !role) return setError("Fill in the name, manufacturer and role.");
    if (agents.some((a) => a.name.toLowerCase() === name.toLowerCase())) return setError(`There is already an agent called ${name}.`);
    const caps = [...new Set(form.caps.split(",").map((c) => c.trim().toLowerCase().replace(/\s+/g, "-").slice(0, 30)).filter(Boolean))].slice(0, 8);
    onAdd({ name, maker, role, capabilities: caps.length ? caps : ["general"] });
  }
  return (
    <form onSubmit={submit} noValidate>
      <label className="field">Name<input value={form.name} maxLength={40} onChange={set("name")} placeholder="Atlas-8" /></label>
      <label className="field">Manufacturer<input value={form.maker} maxLength={40} onChange={set("maker")} placeholder="Northline" /></label>
      <label className="field">Role<input value={form.role} maxLength={40} onChange={set("role")} placeholder="Warehouse mover" /></label>
      <label className="field">
        Capabilities, separated by commas
        <input value={form.caps} maxLength={200} onChange={set("caps")} placeholder="lift, navigate-indoor, pallet" />
      </label>
      <p className="field-error" role="alert">{error}</p>
      <button type="submit" className="btn primary wide">Add to the mesh</button>
    </form>
  );
}
