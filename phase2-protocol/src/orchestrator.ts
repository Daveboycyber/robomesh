import { AutoAwardEngine } from './auto-award.ts';
import { evaluateSla } from './sla-worker.ts';
import type { SlaAction, SlaState } from './sla-worker.ts';
import { SpendingCapGuard } from './spending-cap.ts';
import type {
  EscrowRecord,
  JobSpec,
  RobotBid,
  SettlementAdapter,
  SignedWorkReport,
} from './types.ts';

export interface AwardResult {
  awarded: boolean;
  reason?: string;
  winner?: RobotBid;
  escrow?: EscrowRecord;
}

export class ProtocolOrchestrator {
  private readonly activeJobs = new Map<
    string,
    { job: JobSpec; escrow: EscrowRecord; sla: SlaState }
  >();

  private readonly autoAward: AutoAwardEngine;
  private readonly capGuard: SpendingCapGuard;
  private readonly settlement: SettlementAdapter;

  constructor(
    autoAward: AutoAwardEngine,
    capGuard: SpendingCapGuard,
    settlement: SettlementAdapter,
  ) {
    this.autoAward = autoAward;
    this.capGuard = capGuard;
    this.settlement = settlement;
  }

  async awardJob(job: JobSpec, bids: RobotBid[], nowMs: number): Promise<AwardResult> {
    const winner = this.autoAward.selectWinner(job, bids);
    if (!winner) {
      return { awarded: false, reason: 'No qualifying bids within budget/ETA caps' };
    }

    const capCheck = this.capGuard.check(job.operatorId, winner.robotId, winner.priceUsd);
    if (!capCheck.allowed) {
      return { awarded: false, reason: capCheck.reason };
    }

    const escrow = await this.settlement.lockEscrow(
      job.jobId,
      job.operatorId,
      winner.robotId,
      winner.priceUsd,
    );
    this.capGuard.recordSpend(job.operatorId, winner.robotId, winner.priceUsd);

    this.activeJobs.set(job.jobId, {
      job,
      escrow,
      sla: {
        jobId: job.jobId,
        missedPings: 0,
        lastHeartbeatMs: nowMs,
        redispatchCount: 0,
      },
    });

    return { awarded: true, winner, escrow };
  }

  async completeJob(jobId: string, workReport: SignedWorkReport): Promise<EscrowRecord> {
    const entry = this.activeJobs.get(jobId);
    if (!entry) {
      throw new Error(`Job ${jobId} is not active`);
    }
    const released = await this.settlement.releaseEscrow(entry.escrow.escrowId, workReport);
    this.activeJobs.delete(jobId);
    return released;
  }

  recordHeartbeat(jobId: string, nowMs: number): void {
    const entry = this.activeJobs.get(jobId);
    if (!entry) return;
    entry.sla.lastHeartbeatMs = nowMs;
    entry.sla.missedPings = 0;
  }

  recordMissedPing(jobId: string): void {
    const entry = this.activeJobs.get(jobId);
    if (!entry) return;
    entry.sla.missedPings += 1;
  }

  async checkSla(jobId: string, nowMs: number): Promise<SlaAction> {
    const entry = this.activeJobs.get(jobId);
    if (!entry) {
      throw new Error(`Job ${jobId} is not active`);
    }

    const action = evaluateSla(
      entry.sla,
      nowMs,
      entry.job.graceWindowMs,
      entry.job.maxMissedPings,
      entry.job.maxRedispatches,
    );

    if (action === 'redispatch') {
      if (entry.escrow.status === 'locked') {
        entry.escrow = await this.settlement.refundEscrow(
          entry.escrow.escrowId,
          'sla_timeout_redispatch',
        );
      }
      entry.sla.redispatchCount += 1;
      entry.sla.missedPings = 0;
      entry.sla.lastHeartbeatMs = nowMs;
    } else if (action === 'escalate_human') {
      if (entry.escrow.status === 'locked') {
        entry.escrow = await this.settlement.refundEscrow(
          entry.escrow.escrowId,
          'sla_escalate_human',
        );
      }
      this.activeJobs.delete(jobId);
    }

    return action;
  }
}
