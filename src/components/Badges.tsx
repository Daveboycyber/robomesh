import type { AgentRecord } from "@/types";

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

/** A real device has an address. Everything else is simulated until it does. */
export function Kind({ agent }: { agent: { endpoint?: string } }) {
  const device = !!agent.endpoint;
  return (
    <span className={`badge ${device ? "device" : "sim"}`} title={device ? "A working device with its own address" : "A simulated agent. It is not a working device."}>
      {device ? "Device" : "Simulated"}
    </span>
  );
}
