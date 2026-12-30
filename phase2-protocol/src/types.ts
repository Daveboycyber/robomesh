export type PiEnvironment = 'mainnet' | 'testnet' | 'mock';

export interface JobSpec {
  jobId: string;
  operatorId: string;
  maxBudgetUsd: number;
  maxEtaSeconds: number;
  slaDeadlineMs: number;
  graceWindowMs?: number; // default: 90_000
  maxMissedPings?: number; // default: 3
  maxRedispatches?: number; // default: 2
}

export interface RobotBid {
  bidId: string;
  jobId: string;
  robotId: string;
  priceUsd: number;
  etaSeconds: number;
  reputationScore: number; // 0..100
  submittedAtMs: number;
}

export interface SpendingCapConfig {
  maxPerTaskUsd: number; // default: 50
  maxPerHourUsd: number; // default: 200
  maxPerRobotDayUsd: number; // default: 500
}

export interface SignedWorkReport {
  jobId: string;
  robotId: string;
  completedAtMs: number;
  payloadHash: string;
  signature: string;
}

export interface EscrowRecord {
  escrowId: string;
  jobId: string;
  operatorId: string;
  robotId: string;
  amountUsd: number;
  status: 'locked' | 'released' | 'refunded';
  txRef: string;
}

export interface SettlementAdapter {
  readonly env: PiEnvironment;
  lockEscrow(jobId: string, operatorId: string, robotId: string, amountUsd: number): Promise<EscrowRecord>;
  releaseEscrow(escrowId: string, workReport: SignedWorkReport): Promise<EscrowRecord>;
  refundEscrow(escrowId: string, reason: string): Promise<EscrowRecord>;
}
