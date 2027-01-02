export type AgentStatus = "idle" | "negotiating" | "working" | "offline";

export type TaskStatus =
  | "open"
  | "negotiating"
  | "working"
  | "verified"
  | "settled"
  | "refunded"
  | "cancelled";

export interface Agent {
  id: string;
  name: string;
  maker: string;
  role: string;
  capabilities: string[];
  status: AgentStatus;
  x: number;
  y: number;
  reputation?: number;
  /** How it is drawn; worked out from its capabilities when missing */
  look?: "mover" | "drone" | "courier" | "arm" | "truck" | "cleaner" | "field" | "diver" | "rover" | "disc" | "agent" | "unit";
  /** Web address of a real agent. Without one the agent is simulated. */
  endpoint?: string;
  /** What a connected agent says it is. Not checked. */
  kind?: "device" | "simulator" | "software";
  /** Joined through the shared mesh and bids for itself */
  shared?: boolean;
  /** Open-source project this simulated agent is modelled on */
  repo?: string;
  /** Its record on the shared mesh */
  record?: AgentRecord;
}

/** What the shared mesh knows about an agent: its score out of 100, and what has been checked. */
export interface AgentRecord {
  score: number | null;
  jobs: number;
  signed: boolean;
  ownerVerified: boolean;
  makerVerified: boolean;
}

export interface Bid {
  agentId: string;
  amount: number;
  eta: string;
  round: number;
  active: boolean;
  /** When the shared mesh received it */
  at?: number;
}

export type NegotiationEventType =
  | "opened"
  | "bid"
  | "counter"
  | "revise"
  | "award"
  | "done"
  | "team"
  | "pay"
  | "cancel"
  | "silent"
  | "offline";

export interface NegotiationEvent {
  id: string;
  at: number;
  type: NegotiationEventType;
  message: string;
  round: number;
}

/** replyAt is null when the agent was busy or offline when asked, so no answer is coming. */
export interface Invite {
  agentId: string;
  replyAt: number | null;
  /** A real agent: the answer comes from its own address */
  remote?: boolean;
  /** The most the requester will pay, when this is a counter-offer */
  limit?: number;
}

/** Who said the work is done, and what they said. The digest is a SHA-256 fingerprint of it. */
export interface Proof {
  summary: string;
  telemetry?: string;
  outputHash?: string;
  digest?: string;
  at: number;
  by: "agent" | "operator";
  /** RoboMesh checked the agent's signature on it */
  signatureVerified?: boolean;
  /** Written here for a simulated agent */
  simulated?: boolean;
}

export interface Task {
  id: string;
  title: string;
  description?: string;
  requester: string;
  requesterId?: string;
  /** The offer while open; the awarded bid once awarded */
  amount: number;
  /** The original offer, kept so a job can be reopened */
  offer?: number;
  /** Capability the job needs, if one was chosen */
  needs?: string;
  /** Agents asked to bid that have not answered yet */
  waiting?: Invite[];
  /** When the mesh stops waiting for answers */
  waitUntil?: number;
  /** Optional counter ceiling set by requester */
  counterAmount?: number;
  status: TaskStatus;
  bids: Bid[];
  round: number;
  history: NegotiationEvent[];
  awardedTo?: string;
  proof?: Proof;
  /** Part of the job that a simulated robot hired another for. Real subtasks are on the shared mesh. */
  part?: { title: string; found: string; agentId: string; name?: string; amount: number; doneAt: number; state: "working" | "done" | "dropped" };
  /** Where a simulated robot said it is working */
  place?: { name: string; x: number; y: number; at: number; by?: string };
  /** Its id on the shared mesh, and the key that lets this browser change it there */
  shared?: { id: string; key: string };
  createdAt: number;
  /** A simulated payment: held once authorized, then paid out or refunded. No Pi moves. */
  settlement?: { state: "held" | "paid" | "refunded"; amount: number; physical: number; compute: number; fee: number; refund: number };
}

export interface LedgerSplit {
  role: "physical" | "compute" | "fee" | "refund";
  label: string;
  pi: number;
  /** The agent this share belongs to, when one is on the mesh */
  agentId?: string;
}
export interface LedgerEntry {
  id: string;
  text: string;
  pi: number;
  at: number;
  taskId?: string;
  /** Pi transaction, once paid */
  txid?: string;
  /** No Pi moved for this */
  simulated?: boolean;
  /** Physical, compute, fee and refund, when this came from the shared mesh */
  splits?: LedgerSplit[];
}

export interface Operator {
  username: string;
  uid: string;
  accessToken: string;
}
