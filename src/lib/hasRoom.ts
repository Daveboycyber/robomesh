import type { Agent, Task } from "@/types";

/** Only a real robot on the shared mesh that signs with its own key can hold a room's keys. */
export function hasRoom(task: Task, agents: Agent[]): boolean {
  const robot = agents.find((a) => a.id === task.awardedTo);
  return !!task.shared && !!robot?.shared && !!robot.record?.signed && ["working", "verified", "settled", "refunded"].includes(task.status);
}
