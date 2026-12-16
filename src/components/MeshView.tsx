import type { Agent, Task } from "@/types";
import { repoUrl } from "@/data/openMachines";
import { Scene, type SceneLink } from "@/brand/Scene";

interface MeshViewProps {
  agents: Agent[];
  tasks: Task[];
  capabilityFilter: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onPower: (id: string, online: boolean) => void;
  onRemove: (id: string) => void;
}

/** Links come from the tasks themselves: live bids, then the awarded agent. */
function taskLinks(agents: Agent[], tasks: Task[]): SceneLink[] {
  const links = new Map<string, SceneLink>();
  for (const task of tasks) {
    const from = task.requesterId ?? agents.find((a) => a.name === task.requester)?.id;
    if (!from) continue;
    if (task.status === "open" || task.status === "negotiating") {
      for (const w of task.waiting ?? []) links.set(`${from}-${w.agentId}-ask`, { from, to: w.agentId, kind: "ask" });
      for (const bid of task.bids) {
        if (bid.active) links.set(`${from}-${bid.agentId}-bid`, { from, to: bid.agentId, kind: "bid" });
      }
    } else if (task.status === "working" && task.awardedTo) {
      links.set(`${from}-${task.awardedTo}-won`, { from, to: task.awardedTo, kind: "won" });
    }
  }
  return [...links.values()];
}

export function MeshView({ agents, tasks, capabilityFilter, selectedId, onSelect, onPower, onRemove }: MeshViewProps) {
  const selected = agents.find((a) => a.id === selectedId) ?? agents[0];
  const q = capabilityFilter.trim().toLowerCase();
  const matches = (a: Agent) => a.capabilities.some((c) => c.toLowerCase().includes(q));
  const filtering = q !== "" && agents.some(matches);

  return (
    <>
      <Scene
        agents={agents}
        links={taskLinks(agents, tasks)}
        label="Agents on the mesh. Select one to post a task from it."
        selectedId={selectedId}
        onSelect={onSelect}
        dimmed={(a) => a.status === "offline" || (filtering && !matches(a))}
        tag={(a) => (a.status === "idle" ? null : <span className="node-tag quiet">{a.status}</span>)}
      />
      {selected ? (
        <div className="selected">
          <strong>{selected.name}</strong>
          <span>{selected.role}, made by {selected.maker}</span>
          <span>{selected.capabilities.join(", ")}</span>
          <div className="selected-actions">
            {selected.endpoint || selected.shared ? (
              <span>{selected.status === "offline" ? "Lost connection, waiting for it to return" : selected.shared ? "Live on the shared mesh" : "Connected, live"}</span>
            ) : (
              <button type="button" className="link" onClick={() => onPower(selected.id, selected.status === "offline")}>
                {selected.status === "offline" ? "Bring online" : "Take offline"}
              </button>
            )}
            {selected.repo ? <a href={repoUrl(selected.repo)} target="_blank" rel="noreferrer">Project on GitHub</a> : null}
            {selected.endpoint || selected.repo ? (
              <button type="button" className="link" onClick={() => onRemove(selected.id)}>Remove</button>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
