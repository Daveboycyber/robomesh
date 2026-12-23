import { isLive } from "@/lib/mesh";
import type { Agent, AgentRecord } from "@/types";

const BADGES: { key: keyof Pick<AgentRecord, "signed" | "ownerVerified" | "makerVerified">; label: string; title: string }[] = [
  { key: "makerVerified", label: "Maker verified", title: "RoboMesh checked who makes this agent" },
  { key: "ownerVerified", label: "Owner verified", title: "A Pi user claimed this agent and is paid for its work" },
  { key: "signed", label: "Signed", title: "Every bid and report from this agent is signed with its own key" },
];

/** What has been checked about an agent. Nothing is shown for what has not. */
export function Badges({ record }: { record: AgentRecord }) {
  const shown = BADGES.filter((b) => record[b.key]);
  if (!shown.length) return null;
  return (
    <span className="badges">
      {shown.map((b) => <span key={b.key} className="badge" title={b.title}>{b.label}</span>)}
    </span>
  );
}

/** Simulated, a device, or connected without saying which. What an agent says of itself is not checked. */
export function Kind({ agent }: { agent: Agent }) {
  const [style, label, title] = !isLive(agent) ? ["sim", "Simulated", "Simulated by this page. It is not a working device."]
    : agent.kind === "simulator" ? ["sim", "Simulated", "Connected, but its maker says it runs in a simulator."]
    : agent.kind === "device" ? ["device", "Device", "Its maker says this is a working device."]
    : ["", agent.kind === "software" ? "Software agent" : "Connected", "Connected from outside this page. It has not said it is a working device."];
  return <span className={`badge ${style}`} title={title}>{label}</span>;
}
