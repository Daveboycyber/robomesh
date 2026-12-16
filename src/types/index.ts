export type AgentStatus = "idle" | "negotiating" | "working" | "offline";

export type TaskStatus =
  | "open"
  | "negotiating"
  | "awarded"
  | "working"
  | "settled"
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
  look?: "mover" | "drone" | "courier" | "arm" | "crane" | "rover" | "disc" | "agent" | "unit";
  /** Web address of a real agent. Without one the agent is simulated. */
  endpoint?: string;
  /** Open-source project this simulated agent is modelled on */
  repo?: string;
}

export interface Bid {
  agentId: string;
  amount: number;
  eta: string;
  note?: string;
  round: number;
  active: boolean;
}

export type NegotiationEventType =
  | "opened"
  | "bid"
  | "counter"
  | "revise"
  | "award"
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
  createdAt: number;
}

export interface LedgerEntry {
  id: string;
  text: string;
  pi: number;
  at: number;
  taskId?: string;
}

export interface Operator {
  username: string;
  uid: string;
  accessToken: string;
}
