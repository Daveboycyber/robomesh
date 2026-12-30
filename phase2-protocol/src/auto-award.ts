import type { JobSpec, RobotBid } from './types.ts';

/**
 * Deterministic Auto-Award Engine:
 * Filters bids within budget & ETA caps, then selects the lowest price
 * (breaking ties by fastest ETA, then highest reputation).
 */
export class AutoAwardEngine {
  selectWinner(job: JobSpec, bids: RobotBid[]): RobotBid | null {
    const qualifying = bids.filter(
      (b) =>
        b.jobId === job.jobId &&
        b.priceUsd <= job.maxBudgetUsd &&
        b.etaSeconds <= job.maxEtaSeconds,
    );

    if (qualifying.length === 0) return null;

    qualifying.sort((a, b) => {
      if (a.priceUsd !== b.priceUsd) return a.priceUsd - b.priceUsd;
      if (a.etaSeconds !== b.etaSeconds) return a.etaSeconds - b.etaSeconds;
      return b.reputationScore - a.reputationScore;
    });

    return qualifying[0];
  }
}
