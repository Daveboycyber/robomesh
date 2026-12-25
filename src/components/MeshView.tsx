import type { Agent, Task } from "@/types";
import { repoUrl } from "@/data/openMachines";
import { TRY } from "@/data/connected";
import { skillName } from "@/lib/skills";
import type { SceneLink } from "@/brand/Scene";
import { Kind } from "./Badges";
import { MeshMap } from "./MeshMap";
import { RobotPic } from "./RobotPic";

interface MeshViewProps {
  agents: Agent[];
  tasks: Task[];
  capabilityFilter: string;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onPower: (id: string, online: boolean) => void;
  onRemove: (id: string) => void;
  /** Start a job that this agent needs help with */
  onPost: (id: string) => void;
}

const DOING: Record<Agent["status"], string> = { idle: "Free", negotiating: "Naming a price", working: "On a job", offline: "Switched off" };
const doing = (a: Agent) => (a.shared && a.status === "offline" ? "Not connected" : DOING[a.status]);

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
      // The robot it hired for part of the job
      if (task.part?.state === "working") links.set(`${task.awardedTo}-${task.part.agentId}-won`, { from: task.awardedTo, to: task.part.agentId, kind: "won" });
    }
  }
  return [...links.values()];
}

export function MeshView({ agents, tasks, capabilityFilter, selectedId, onSelect, onPower, onRemove, onPost }: MeshViewProps) {
  const selected = agents.find((a) => a.id === selectedId) ?? agents[0];
  const q = capabilityFilter.trim().toLowerCase();
  const matches = (a: Agent) => a.capabilities.some((c) => c.toLowerCase().includes(q));
  const filtering = q !== "" && agents.some(matches);
  const off = selected?.status === "offline";

  return (
    <>
      <div className="map-wrap">
        <MeshMap
          agents={agents}
          links={taskLinks(agents, tasks)}
          selectedId={selectedId}
          onSelect={onSelect}
          dimmed={(a) => a.status === "offline" || (filtering && !matches(a))}
          tag={(a) => (a.status === "idle" ? null : <span className={`spot-tag ${a.status}`}>{doing(a)}</span>)}
        />
        <ul className="key" aria-label="What the map shows">
          <li><i className="k-bid" />Named a price</li>
          <li><i className="k-won" />Doing a job</li>
          <li><i className="k-ring" />The one you chose</li>
        </ul>
      </div>
      {selected ? (
        <div className="selected">
          <RobotPic agent={selected} size={84} />
          <div>
            <p><strong>{selected.name}</strong> <Kind agent={selected} /></p>
            <p>{selected.role}, made by {selected.maker}. {doing(selected)}.</p>
            <p>Can do: {selected.capabilities.map(skillName).join(", ")}</p>
            {TRY[selected.id] ? <p>Try a job like “{TRY[selected.id]}”. It bids when the job names a place it knows.</p> : null}
          </div>
          <div className="selected-actions">
            <button type="button" className="btn small" disabled={off} onClick={() => onPost(selected.id)}>Get help for {selected.name}</button>
            {selected.endpoint || selected.shared ? (
              <span>{off ? "Not connected right now. It comes back by itself." : selected.shared ? "Live on the shared mesh" : "Connected, live"}</span>
            ) : (
              <button type="button" className="link" onClick={() => onPower(selected.id, off)}>{off ? "Switch on" : "Switch off"}</button>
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
