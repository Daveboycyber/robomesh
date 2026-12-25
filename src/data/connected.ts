import type { Agent } from "@/types";

/**
 * Robots we connected to the shared mesh ourselves. They stay in the app while they are away, shown as
 * not connected. The shared mesh is what says when one is online, and what its record is.
 * The words come from each robot's own card there.
 */
export const connectedRobots: Agent[] = [
  {
    id: "ag_45250172c309", name: "Turtle-1", maker: "ROS 2", role: "Mobile robot (turtlesim)", look: "disc",
    capabilities: ["navigate-indoor", "deliver"], shared: true, status: "offline", x: 45, y: 12,
    record: { score: null, jobs: 0, signed: true, ownerVerified: true, makerVerified: false },
  },
];

/** Jobs a robot understands: it bids only when the title names a place it knows. */
export const TRY: Record<string, string> = { ag_45250172c309: "Bring parts to rack 4" };

export const isOurs = (id: string) => connectedRobots.some((r) => r.id === id);

/** The same agents, with ours among them. */
export function withConnected(agents: Agent[]): Agent[] {
  const missing = connectedRobots.filter((r) => !agents.some((a) => a.id === r.id));
  return missing.length ? [...agents, ...missing] : agents;
}
