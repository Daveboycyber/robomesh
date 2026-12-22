export type AgentStatus = "idle" | "negotiating" | "working" | "offline";

export type TaskStatus =
  | "open"
  | "negotiating"
  | "awarded"
  | "working"
  | "verified"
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
  settledCount?: number;
  signedSettlements?: number;
  completionRate?: number;
  source?: "seed" | "ui" | "external";
  endpoint?: string;
  publicKey?: string;
  keyFingerprint?: string;
  identityVerified?: boolean;
}

export interface Bid {
  agentId: string;
  amount: number;
  eta: string;
  note?: string;
  round: number;
  active: boolean;
  signature?: string;
  signatureVerified?: boolean;
}

export type NegotiationEventType =
  | "opened"
  | "bid"
  | "counter"
  | "revise"
  | "award"
  | "attest"
  | "cancel";

export interface NegotiationEvent {
  id: string;
  at: number;
  type: NegotiationEventType;
  message: string;
  round: number;
}

export interface ExecutionProof {
  agentId: string;
  summary: string;
  telemetry?: string;
  outputHash?: string;
  proofDigest: string;
  verifiedAt: number;
  source: "external" | "operator";
  signature?: string;
  signatureVerified?: boolean;
  keyFingerprint?: string;
}

export interface Task {
  id: string;
  title: string;
  description?: string;
  requester: string;
  requesterId?: string;
  /** Original offer / budget ceiling */
  amount: number;
  /** Optional counter ceiling set by requester */
  counterAmount?: number;
  status: TaskStatus;
  bids: Bid[];
  round: number;
  history: NegotiationEvent[];
  awardedTo?: string;
  executionProof?: ExecutionProof;
  txid?: string;
  settledAt?: number;
  settlementSplit?: SettlementSplit;
  createdAt: number;
}

export interface SplitRecipient {
  role: "physical" | "compute";
  label: string;
  agentId?: string | null;
  share: number;
  pi: number;
}

export interface SettlementSplit {
  total: number;
  physicalShare: number;
  computeShare: number;
  recipients: SplitRecipient[];
}

export interface LedgerEntry {
  id: string;
  text: string;
  pi: number;
  at: number;
  taskId?: string;
  txid?: string;
  intentId?: string;
  splits?: SplitRecipient[];
}

export interface Operator {
  username: string;
  uid?: string;
  accessToken?: string;
  sessionToken?: string;
  verified?: boolean;
}

export interface PendingSettlement {
  intentId: string;
  taskId: string;
  title: string;
  requester: string;
  awardedAgentId: string;
  awardedAgent: string;
  amount: number;
  createdAt: number;
}

export interface MeshState {
  agents: Agent[];
  tasks: Task[];
  ledger: LedgerEntry[];
  selectedAgentId: string | null;
  operator: Operator | null;
  pendingSettlements?: Record<string, PendingSettlement>;
}
