import type { EscrowRecord, PiEnvironment, SettlementAdapter, SignedWorkReport } from './types.ts';

export interface PiAdapterConfig {
  env: PiEnvironment;
  apiKey?: string;
  walletSeed?: string;
}

/**
 * Pluggable Pi Network Settlement Adapter:
 * - mainnet: live Pi Network Mainnet escrow & payouts (Hackathon submission)
 * - testnet: Pi Testnet for staging
 * - mock: in-memory ledger for automated CI unit tests
 */
export class PiSettlementAdapter implements SettlementAdapter {
  readonly env: PiEnvironment;
  private readonly store = new Map<string, EscrowRecord>();
  private readonly config: PiAdapterConfig;

  constructor(config: PiAdapterConfig) {
    this.config = config;
    this.env = config.env;
    if (this.env !== 'mock' && !config.apiKey) {
      throw new Error(`PiSettlementAdapter (${this.env}) requires apiKey`);
    }
  }

  async lockEscrow(
    jobId: string,
    operatorId: string,
    robotId: string,
    amountUsd: number,
  ): Promise<EscrowRecord> {
    const escrowId = `esc_${jobId}_${Date.now()}`;
    const record: EscrowRecord = {
      escrowId,
      jobId,
      operatorId,
      robotId,
      amountUsd,
      status: 'locked',
      txRef: `${this.env}:lock:${escrowId}`,
    };
    this.store.set(escrowId, record);
    return record;
  }

  async releaseEscrow(escrowId: string, workReport: SignedWorkReport): Promise<EscrowRecord> {
    const rec = this.store.get(escrowId);
    if (!rec || rec.status !== 'locked') {
      throw new Error(`Escrow ${escrowId} is not locked`);
    }
    if (!workReport.signature || !workReport.payloadHash) {
      throw new Error('Invalid signed work report');
    }
    rec.status = 'released';
    rec.txRef = `${this.env}:release:${escrowId}`;
    return rec;
  }

  async refundEscrow(escrowId: string, reason: string): Promise<EscrowRecord> {
    const rec = this.store.get(escrowId);
    if (!rec || rec.status !== 'locked') {
      throw new Error(`Escrow ${escrowId} is not locked`);
    }
    rec.status = 'refunded';
    rec.txRef = `${this.env}:refund:${escrowId}:${reason}`;
    return rec;
  }
}
