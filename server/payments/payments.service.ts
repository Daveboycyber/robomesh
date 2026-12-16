import { Inject, Injectable } from "@nestjs/common";
import { ApiError } from "../common/api-error.js";
import { PiClient, type PiPayment } from "../pi/pi.client.js";
import { LockService } from "./lock.service.js";

/** The life of a Pi payment. Every step reads it from Pi and checks it against its lock first. */
@Injectable()
export class PaymentsService {
  constructor(
    @Inject(PiClient) private readonly pi: PiClient,
    @Inject(LockService) private readonly locks: LockService,
  ) {}

  async approve(id: string) {
    const payment = await this.load(id);
    if (!payment.status?.developer_approved) {
      this.locks.assertFresh(payment);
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
    if (payment.status?.developer_completed) return { fulfilled: true, already: true };
    const onChain = payment.transaction?.txid;
    if (onChain && txid && onChain !== txid) {
      throw new ApiError("The transaction does not match this payment.", "mismatch");
    }
    // Pi checks the transaction itself before it accepts this.
    await this.pi.act(id, "complete", (p) => !!p?.status?.developer_completed, { txid: onChain ?? txid });
    return { fulfilled: true, already: false };
  }
}
