import { useMemo } from "react";
import { isLive } from "@/lib/mesh";
import { skillChoices, skillName } from "@/lib/skills";
import type { Agent } from "@/types";
import { Dropdown } from "./Dropdown";
import { RobotPic } from "./RobotPic";
import { AddAgent, type NewAgent } from "./AddAgent";
import { Badges, Kind } from "./Badges";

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
  const filtered = useMemo(() => {
    if (!capabilityFilter.trim()) return agents;
    const q = capabilityFilter.trim().toLowerCase();
    return agents.filter((a) =>
      a.capabilities.some((c) => c.toLowerCase().includes(q))
    );
  }, [agents, capabilityFilter]);

  const real = filtered.filter(isLive);
  const rows = (list: Agent[]) => (
    <ul className="agents">
      {list.map((a) => (
        <li key={a.id}>
          <button type="button" aria-pressed={a.id === selectedId} onClick={() => onSelect(a.id)}>
            <RobotPic agent={a} size={76} />
            <span className="agent-text">
              <strong>{a.name}</strong>
              <span>{a.role}, {a.maker} <Kind agent={a} /></span>
              <span>{a.capabilities.map(skillName).join(", ")}</span>
            </span>
            <span className="agent-side">
              <span className={`state ${a.status}`}>{{ idle: "Free", negotiating: "Naming a price", working: "On a job", offline: a.shared ? "Not connected" : "Off" }[a.status]}</span>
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
  );

  return (
    <div>
      <Dropdown id="find-skill" label="Find a robot by what it can do" value={capabilityFilter} onChange={onFilterChange}
        options={skillChoices(agents, "All robots", capabilityFilter)} />

      {filtered.length === 0 ? (
        <p className="empty">
          No robot can do “{skillName(capabilityFilter)}” yet. Add one, or{" "}
          <button type="button" className="link" onClick={() => onFilterChange("")}>
            clear the filter
          </button>
          .
        </p>
      ) : (
        <>
          {real.length ? (
            <>
              <h3 className="agents-head">Connected robots</h3>
              <p className="hint">Outside this page, on the shared mesh. They set their own prices and send their own reports.</p>
              {rows(real)}
              <h3 className="agents-head">Simulated robots</h3>
              <p className="hint">Here for practice. This page plays their part.</p>
            </>
          ) : null}
          {rows(filtered.filter((a) => !isLive(a)))}
        </>
      )}

      <AddAgent agents={agents} onAdd={onRegister} />
    </div>
  );
}
