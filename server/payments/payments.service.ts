import { Inject, Injectable, Logger } from "@nestjs/common";
import { ApiError } from "../common/api-error.js";
import { MeshService } from "../mesh/mesh.service.js";
import { PiClient, type PiPayment } from "../pi/pi.client.js";
import { Store } from "../store/store.js";
import { LockService } from "./lock.service.js";

const CLAIM_TTL = 30 * 86400;

/** Off until the app wallet is approved: no new payment can start. One already open can still finish. */
export const paymentsLive = () => process.env.PAYMENTS_LIVE?.trim() === "true";

/** The life of a Pi payment. Every step reads it from Pi and checks it against its lock first. */
@Injectable()
export class PaymentsService {
  private readonly log = new Logger("Payments");

  constructor(
    @Inject(PiClient) private readonly pi: PiClient,
    @Inject(LockService) private readonly locks: LockService,
    @Inject(Store) private readonly store: Store,
    @Inject(MeshService) private readonly mesh: MeshService,
  ) {}

  async approve(id: string) {
    const payment = await this.load(id);
    if (!payment.status?.developer_approved) {
      this.locks.assertFresh(payment);
      await this.claim(id, payment);
      await this.pi.act(id, "approve", (p) => !!p?.status?.developer_approved);
    }
    return { status: "approved" };
  }

  async complete(id: string, txid: string) {
    return this.finish(id, await this.load(id), txid);
  }

  /** Find out where an interrupted payment stands, and finish it if the Pi was already sent. */
  async resume(id: string, txid?: string) {
    const payment = await this.load(id);
    const sent = payment.transaction?.txid ?? txid;
    if (!sent && !payment.status?.developer_completed) return { fulfilled: false };
    return this.finish(id, payment, sent);
  }

  /** Drop a payment that was opened but never sent, so a new one can be made. */
  async cancel(id: string) {
    const payment = await this.load(id);
    if (payment.transaction?.txid || payment.status?.developer_completed) {
      throw new ApiError("This payment has already been sent, so it cannot be cancelled.", "paid");
    }
    await this.pi.act(id, "cancel", (p) => !!p?.status?.cancelled);
    return { status: "cancelled" };
  }

  /**
   * One settlement takes one payment. The first payment to ask holds the claim; another can only
   * take it over once Pi says the first was cancelled. Needs the database, so it is skipped without one.
   */
  private async claim(id: string, payment: PiPayment): Promise<void> {
    if (!this.store.ready) return;
    const { taskId, intentId } = payment.metadata ?? {};
    const key = `claim:${taskId ?? intentId}`;
    const holder = await this.store.claim(key, id, CLAIM_TTL);
    if (holder === id) return;
    const other = (await this.pi.payment(holder))?.status;
    if ((other?.cancelled || other?.user_cancelled) && (await this.store.reclaim(key, holder, id, CLAIM_TTL))) return;
    throw new ApiError("Another payment for this task is already open.", "conflict");
  }

  private async load(id: string): Promise<PiPayment> {
    const payment = await this.pi.payment(id);
    if (!payment) throw new ApiError("Pi does not know this payment.", "mismatch");
    this.locks.verify(payment);
    if (payment.status?.cancelled || payment.status?.user_cancelled) {
      throw new ApiError("This Pi payment was cancelled.", "cancelled");
    }
    return payment;
  }

  private async finish(id: string, payment: PiPayment, txid?: string) {
    const onChain = payment.transaction?.txid;
    if (payment.status?.developer_completed) return this.record(payment, onChain, true);
    if (onChain && txid && onChain !== txid) {
      throw new ApiError("The transaction does not match this payment.", "mismatch");
    }
    // Pi checks the transaction itself before it accepts this.
    await this.pi.act(id, "complete", (p) => !!p?.status?.developer_completed, { txid: onChain ?? txid });
    return this.record(payment, onChain ?? txid, false);
  }

  /** The Pi has moved, so this always succeeds. A missed mark is made the next time it is asked about. */
  private async record(payment: PiPayment, txid: string | undefined, already: boolean) {
    const taskId = payment.metadata?.taskId;
    if (typeof taskId === "string" && this.store.ready && payment.user_uid) {
      // Held, not passed on yet: it goes to the agent's owner once the work is accepted.
      await this.mesh.funded(taskId, payment.amount!, txid ?? null, payment.user_uid).catch(() => this.log.warn("A paid task could not be marked as paid"));
    }
    return { fulfilled: true, already, txid: txid ?? null };
  }
}
