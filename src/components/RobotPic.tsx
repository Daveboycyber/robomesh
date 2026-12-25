import type { Agent } from "@/types";
import { machineKind } from "@/brand/Machines";
import { openMachines } from "@/data/openMachines";
import { seedAgents } from "@/data/seed";

const OURS = seedAgents.map((a) => a.id);
const BY_LOOK = {
  mover: "atlas", drone: "nimbus", courier: "kite", arm: "forge", truck: "harbor",
  cleaner: "sable", field: "juno", diver: "reef",
  rover: "osr", disc: "turtlebot4", agent: "rosa", unit: "turtlebot4",
} as const;

/** Which 3D model stands for an agent: its own if we have one, or one that does the same kind of work. */
export function modelFor(agent: Agent): string {
  if (OURS.includes(agent.id)) return agent.id;
  const open = agent.repo && openMachines.find((m) => m.repo === agent.repo);
  return open ? open.id : BY_LOOK[machineKind(agent)];
}

/** A picture of an agent, rendered from the same 3D models as the map. */
export function RobotPic({ agent, size }: { agent: Agent; size: number }) {
  return <img className="robot-pic" src={`/robots/${modelFor(agent)}.webp`} alt="" width={size} height={size} loading="lazy" />;
}
