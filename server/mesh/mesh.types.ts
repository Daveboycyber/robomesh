import type { Auto, Cancel } from "../protocol/types.js";

export interface SharedAgent {
  id: string; name: string; maker: string; role: string; capabilities: string[];
  keyHash: string; seen: number;
  /** Ed25519 key in base64url. With one, every call this agent makes must be signed. */
  publicKey?: string | null;
  /** What the agent says it is. Not checked. */
  kind?: "device" | "simulator" | "software";
}
export interface SharedBid { agentId: string; amount: number; eta: string; round: number; at: number }
/** The request an agent signed, kept so anyone with its public key can check it later. */
export interface Signed { publicKey: string; t: number; sig: string; body: string }
/** What was reported, by whom, and a SHA-256 fingerprint of it. A report, not evidence on its own. */
export interface Proof {
  summary: string; telemetry?: string; outputHash?: string; digest: string; at: number; by: "agent" | "operator";
  /** Present when a signing agent sent the report */
  signed?: Signed;
  /** True when the report was signed by the awarded agent. Re-checked before any payout. */
  signatureVerified?: boolean;
}
/** The operator's money, held by RoboMesh until the work is accepted or a dispute is settled. */
export interface Escrow {
  amount: number; txid: string | null; paidAt: number;
  /** Who paid, from Pi. Private: a refund goes back here. */
  uid: string;
}
export interface Dispute {
  reason: string;
  /** What the operator asks to get back */
  refund: number;
  at: number;
  /** The agent's side */
  answer: { text: string; at: number; signed?: Signed } | null;
}
/**
 * unproven: the agent never sent a signed report, so the operator got everything back.
 * changed: the job was reopened, cancelled or re-priced while being paid for, so all of it went back.
 */
export interface Resolution { refund: number; by: "agent" | "admin" | "operator" | "timeout" | "failed" | "unproven" | "changed"; at: number }
/** The last agent that won the job and could not do it. */
export interface Failure { agentId: string; name: string; reason: string; at: number }
export interface Split {
  fee: number; owner: number; refund: number; feeBps: number;
  /** Of the owner amount: the physical robot operator and the compute node. Sums to owner. */
  physical: number; compute: number;
}

export type TaskStatus = "open" | "working" | "verified" | "disputed" | "settled" | "refunded" | "cancelled";

export interface SharedTask {
  id: string; title: string; requester: string; needs: string | null;
  offer: number; limit: number | null; round: number;
  /** When the current round started, for response times */
  roundAt?: number;
  /**
   * open: taking bids. working: awarded. verified: the work is reported done.
   * disputed: the operator asked for money back. settled: paid out. refunded: all money went back.
   */
  status: TaskStatus;
  bids: SharedBid[];
  /** agentId is null when the job went to an agent that only exists in the operator's browser */
  award: { agentId: string | null; name: string; amount: number; at?: number; sig?: string | null } | null;
  proof: Proof | null; txid: string | null;
  escrow?: Escrow | null;
  /** When held money goes to the agent's owner if nobody disputes it */
  releaseAt?: number | null;
  dispute?: Dispute | null;
  resolution?: Resolution | null;
  split?: Split | null;
  failure?: Failure | null;
  /**
   * Delegation. A subtask records its parent and the agent that hired it.
   * One level only: a subtask cannot itself be delegated.
   */
  parentId?: string | null;
  delegatedBy?: string | null;
  /** RoboMesh picks the robot and watches over the job. Null: the operator does it all */
  auto?: Auto | null;
  /** Robots that were taken off this job */
  cancels?: Cancel[];
  /** Money was held when its robot was replaced, so it was refunded and the job posted again as this one */
  repostAs?: string | null;
  reposted?: boolean;
  keyHash: string; created: number; updated: number;
}

/** One closed task on the shared ledger. Public: no payer id, no keys. */
export interface MeshLedgerEntry {
  id: string;
  text: string;
  /** Amount that was held for the task */
  pi: number;
  at: number;
  taskId: string;
  txid?: string;
  splits: { role: "physical" | "compute" | "fee" | "refund"; label: string; pi: number; agentId?: string }[];
}

export type PayoutState = "queued" | "waiting-owner" | "sending" | "sent" | "failed" | "kept";

/** Pi that RoboMesh owes someone: a robot's owner for its work, or an operator for a refund. */
export interface Payout {
  id: string; taskId: string; kind: "owner" | "refund";
  amount: number; memo: string;
  /** For an owner payout: the agent, whose owner is looked up when it is sent */
  agentId: string | null;
  /** For a refund: who paid. Private. */
  uid: string | null;
  state: PayoutState;
  paymentId: string | null;
  /** The transaction built for it, kept before it is sent so it is never sent twice */
  tx: { hash: string; xdr: string; until: number } | null;
  txid: string | null;
  note: string | null;
  created: number; updated: number;
}

/** A training sample from a finished, agent-signed report. Public: no keys, no payer. */
export interface LearningSample {
  id: string;
  taskId: string;
  title: string;
  needs: string | null;
  agentId: string;
  summary: string;
  telemetry?: string;
  outputHash?: string;
  digest: string;
  at: number;
}

/** A named place an agent published for others to use. */
export interface SharedPlace {
  id: string;
  name: string;
  x: number;
  y: number;
  theta?: number | null;
  publishedBy: string;
  at: number;
}

/** A short observation an agent published, optionally tied to a place. */
export interface SharedObservation {
  id: string;
  text: string;
  placeId?: string | null;
  publishedBy: string;
  at: number;
}
