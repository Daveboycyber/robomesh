export interface SharedAgent {
  id: string; name: string; maker: string; role: string; capabilities: string[];
  keyHash: string; seen: number;
}
export interface SharedBid { agentId: string; amount: number; eta: string; round: number; at: number }
/** What was reported, by whom, and a SHA-256 fingerprint of it. A report, not evidence on its own. */
export interface Proof { summary: string; telemetry?: string; outputHash?: string; digest: string; at: number; by: "agent" | "operator" }
export interface SharedTask {
  id: string; title: string; requester: string; needs: string | null;
  offer: number; limit: number | null; round: number;
  status: "open" | "working" | "verified" | "settled" | "cancelled";
  bids: SharedBid[];
  /** agentId is null when the job went to an agent that only exists in the operator's browser */
  award: { agentId: string | null; name: string; amount: number } | null;
  proof: Proof | null; txid: string | null;
  keyHash: string; created: number; updated: number;
}
