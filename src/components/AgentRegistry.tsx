import { useMemo } from "react";
import type { Agent } from "@/types";
import { MachineIcon } from "@/brand/Machines";
import { AddAgent, type NewAgent } from "./AddAgent";
import { Badges } from "./Badges";

const SUGGESTED_CAPS = [
  "lift",
  "navigate-indoor",
  "navigate-outdoor",
  "aerial",
  "pallet",
  "package",
  "inspect",
  "assemble",
  "mapping",
  "heavy-lift",
  "multispectral",
  "doorstep",
];

interface AgentRegistryProps {
  agents: Agent[];
  selectedId: string | null;
  capabilityFilter: string;
  onFilterChange: (cap: string) => void;
  onSelect: (id: string) => void;
  onRegister: (agent: NewAgent) => void;
}

export function AgentRegistry({
  agents,
  selectedId,
  capabilityFilter,
  onFilterChange,
  onSelect,
  onRegister,
}: AgentRegistryProps) {
  const allCaps = useMemo(() => {
    const set = new Set<string>();
    agents.forEach((a) => a.capabilities.forEach((c) => set.add(c)));
    SUGGESTED_CAPS.forEach((c) => set.add(c));
    return Array.from(set).sort();
  }, [agents]);

  const filtered = useMemo(() => {
    if (!capabilityFilter.trim()) return agents;
    const q = capabilityFilter.trim().toLowerCase();
    return agents.filter((a) =>
      a.capabilities.some((c) => c.toLowerCase().includes(q))
    );
  }, [agents, capabilityFilter]);

  return (
    <div>
      <label className="field">
        Find by capability
        <input
          value={capabilityFilter}
          onChange={(e) => onFilterChange(e.target.value)}
          placeholder="aerial, pallet, lift"
          list="cap-suggestions"
        />
      </label>
      <datalist id="cap-suggestions">
        {allCaps.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      <div className="chips scroll-x">
        {allCaps.slice(0, 12).map((c) => (
          <button
            key={c}
            type="button"
            className="chip"
            aria-pressed={capabilityFilter === c}
            onClick={() => onFilterChange(capabilityFilter === c ? "" : c)}
          >
            {c}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <p className="empty">
          No agent has “{capabilityFilter}” yet. Register one, or{" "}
          <button type="button" className="link" onClick={() => onFilterChange("")}>
            clear the filter
          </button>
          .
        </p>
      ) : (
        <ul className="agents">
          {filtered.map((a) => (
            <li key={a.id}>
              <button type="button" aria-pressed={a.id === selectedId} onClick={() => onSelect(a.id)}>
                <MachineIcon agent={a} size={68} />
                <span className="agent-text">
                  <strong>{a.name}</strong>
                  <span>{a.role}, {a.maker}{a.endpoint || a.shared ? ", live" : ""}</span>
                  <span>{a.capabilities.join(", ")}</span>
                </span>
                <span className="agent-side">
                  <span className={`state ${a.status}`}>{a.status}</span>
                  {a.record ? (
                    <span title={`${a.record.jobs} paid ${a.record.jobs === 1 ? "job" : "jobs"} on the shared mesh`}>
                      {a.record.score == null ? "New" : `${a.record.score} / 100`}
                    </span>
                  ) : a.reputation != null ? <span>{a.reputation.toFixed(1)} / 5</span> : null}
                  {a.record ? <Badges record={a.record} /> : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <AddAgent agents={agents} onAdd={onRegister} />
    </div>
  );
}
