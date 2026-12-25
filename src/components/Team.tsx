import type { SharedTask } from "@/lib/sharedMesh";
import type { Agent, Task } from "@/types";
import { RobotPic } from "./RobotPic";

interface Props {
  task: Task;
  /** Parts a real agent posted on the shared mesh for others to do */
  subtasks: SharedTask[];
  agents: Agent[];
}

const STATE: Record<SharedTask["status"], string> = {
  open: "Taking bids", working: "Working", verified: "Done", disputed: "Disputed", settled: "Paid", refunded: "Refunded", cancelled: "Cancelled",
};

/** Who else works on a job: the robots that the winner hired for parts of it. */
export function Team({ task, subtasks, agents }: Props) {
  const { part } = task;
  if (!part && !subtasks.length) return null;
  const find = (id?: string | null) => agents.find((a) => a.id === id);
  const boss = find(task.awardedTo)?.name ?? "The robot";
  const helper = find(part?.agentId);
  return (
    <div className="team">
      <h4>{boss} hired help</h4>
      <ul>
        {subtasks.map((s) => {
          const agent = find(s.award?.agentId);
          return (
            <li key={s.id}>
              {agent ? <RobotPic agent={agent} size={46} /> : <i />}
              <div><strong>{s.title}</strong><span>{s.award ? `${s.award.name}, ${s.award.amount.toFixed(2)} Pi` : `Up to ${s.offer.toFixed(2)} Pi`}</span></div>
              <span className={`state ${s.status}`}>{STATE[s.status]}</span>
            </li>
          );
        })}
        {part ? (
          <li>
            {helper ? <RobotPic agent={helper} size={46} /> : <i />}
            <div><strong>{part.title}</strong><span>{helper?.name ?? "A robot that left"}, {part.amount.toFixed(2)} Pi</span></div>
            <span className={`state ${part.state}`}>{part.state === "working" ? "Working" : part.state === "done" ? "Done" : "Left"}</span>
          </li>
        ) : null}
      </ul>
      <p className="hint">This comes out of {boss}'s pay. You pay nothing extra.{part ? " Simulated." : ""}</p>
    </div>
  );
}
