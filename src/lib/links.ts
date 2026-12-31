import type { SceneLink } from "@/brand/Scene";
import type { Agent, Task } from "@/types";

/** Lines between robots come from the jobs themselves: who is asked, who named a price, who has the job. */
export function taskLinks(agents: Agent[], tasks: Task[]): SceneLink[] {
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
