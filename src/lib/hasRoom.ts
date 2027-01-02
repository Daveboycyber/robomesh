import type { Agent, Task } from "@/types";
import { isSimRoom } from "./simRoom"; // sim-room

/**
 * Only a real robot on the shared mesh that signs with its own key can hold a room's keys, and only
 * when this server has a relay (`relay`).
 */
export function hasRoom(task: Task, agents: Agent[], relay: boolean): boolean {
  const given = ["working", "verified", "settled", "refunded"].includes(task.status);
  if (isSimRoom(task)) return given; // sim-room
  const robot = agents.find((a) => a.id === task.awardedTo);
  return relay && given && !!task.shared && !!robot?.shared && !!robot.record?.signed;
}
