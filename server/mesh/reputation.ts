/**
 * What an agent has done on the mesh, kept for a year under its id. An agent that signs with a key
 * keeps the same id when it comes back, so its record follows it. One without a key starts afresh.
 */
export interface Profile {
  agentId: string;
  publicKey: string | null;
  /** The Pi user paid for this agent's work. Private: never sent out. */
  owner: { uid: string; username: string } | null;
  /** Checked by RoboMesh itself */
  makerVerified: boolean;
  /** SHA-256 of the one-time code the owner uses to claim this agent, and when it stops working */
  claim: { hash: string; until: number } | null;
  stats: Stats;
}

export interface Stats {
  bids: number;
  /** Sum of bid / offer, to show whether this agent prices high or low */
  priceRatio: number;
  /** Sum of the time from a round opening to this agent's bid */
  responseMs: number;
  awarded: number;
  /** Work reported done, by the agent or the operator */
  completed: number;
  /** Paid out to its owner */
  settled: number;
  disputed: number;
  /** Disputes that ended with money given back */
  refunded: number;
  earned: number;
}

export const emptyStats = (): Stats => ({
  bids: 0, priceRatio: 0, responseMs: 0, awarded: 0, completed: 0, settled: 0, disputed: 0, refunded: 0, earned: 0,
});

export const newProfile = (agentId: string, publicKey: string | null): Profile => ({
  agentId, publicKey, owner: null, makerVerified: false, claim: null, stats: emptyStats(),
});

/** Neutral starting score, so a new agent is neither ahead of nor behind a proven one by default. */
export const NEW_SCORE = 60;

export interface Reputation {
  /** 0 to 100, or null before the agent has had a job */
  score: number | null;
  jobs: number;
  completion: number | null;
  disputeRate: number | null;
  avgResponseSec: number | null;
  /** Average bid as a share of the offer: 0.8 means it asks 80% of what was offered */
  priceRatio: number | null;
  earned: number;
}

const share = (n: number, of: number) => (of ? +(n / of).toFixed(3) : null);

export function reputationOf(s: Stats): Reputation {
  // Smoothed, so one job does not make a perfect or a ruined record.
  const completion = (s.completed + 1) / (s.awarded + 2);
  const closed = s.settled + s.disputed;
  const disputes = (s.refunded + 0.5 * (s.disputed - s.refunded)) / (closed + 2);
  return {
    score: s.awarded ? Math.round(100 * completion * (1 - disputes)) : null,
    jobs: s.settled,
    completion: share(s.completed, s.awarded),
    disputeRate: share(s.disputed, closed),
    avgResponseSec: s.bids ? +(s.responseMs / s.bids / 1000).toFixed(1) : null,
    priceRatio: share(s.priceRatio, s.bids),
    earned: +s.earned.toFixed(7),
  };
}

/**
 * How good a bid is once the agent's record is counted: the price divided by how much the record
 * can be trusted. Lower is better. A 90-score agent at 1 Pi ranks above a 40-score one at 0.8 Pi.
 */
export const bidValue = (amount: number, score: number | null) => amount / (0.5 + (score ?? NEW_SCORE) / 200);
