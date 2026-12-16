import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { ApiError } from "../common/api-error.js";
import { PiClient, type PiPayment } from "../pi/pi.client.js";

const MEMO_PREFIX = "RoboMesh settlement";
/** A lock must be approved within this time. Finishing a payment already sent has no limit. */
const TTL_MS = 30 * 60 * 1000;

export interface Lock {
  intentId: string;
  issuedAt: number;
  amount: string;
  memo: string;
  uid: string;
  /** The task on the shared mesh this pays for, if it is one */
  taskId?: string;
}

/** At most seven decimals, no trailing zeros, so the same amount always signs the same way. */
const canonical = (amount: number) => amount.toFixed(7).replace(/\.?0+$/, "");

/**
 * A lock is a signed promise: this person may pay this amount with this memo. There is no
 * database, so the signature travels with the payment and is checked when Pi sends it back.
 */
@Injectable()
export class LockService {
  constructor(@Inject(PiClient) private readonly pi: PiClient) {}

  create(title: string, amount: number, uid: string, taskId?: string) {
    this.pi.requireKey();
    const memo = `${MEMO_PREFIX}: ${title.replace(/\s+/g, " ").slice(0, 48).trim()}`;
    const lock: Lock = { intentId: randomUUID(), issuedAt: Date.now(), amount: canonical(amount), memo, uid, taskId };
    return { taskId, intentId: lock.intentId, issuedAt: lock.issuedAt, amount: Number(lock.amount), memo, proof: this.sign(lock) };
  }

  /**
   * Fields are JSON encoded first, so no title can be written to pass for another field.
   * SETTLEMENT_SECRET is optional; with it set, replacing the Pi API key does not strand
   * payments that are still open.
   */
  sign(lock: Lock): string {
    const secret = process.env.SETTLEMENT_SECRET?.trim() || this.pi.requireKey();
    const message = JSON.stringify(["robomesh-lock-v2", lock.intentId, lock.issuedAt, lock.amount, lock.memo, lock.uid, lock.taskId ?? ""]);
    return createHmac("sha256", secret).update(message).digest("hex");
  }

  /** Make sure a payment read from Pi is exactly one this server locked, for the same person. */
  verify(payment: PiPayment): void {
    const { intentId, issuedAt, proof, taskId } = payment.metadata ?? {};
    const { memo, user_uid: uid, amount, direction } = payment;
    const complete = typeof intentId === "string" && typeof issuedAt === "number" && typeof proof === "string"
      && typeof memo === "string" && typeof uid === "string" && typeof amount === "number" && Number.isFinite(amount)
      && (taskId === undefined || typeof taskId === "string");
    if (complete && (!direction || direction === "user_to_app")) {
      const expected = Buffer.from(this.sign({ intentId, issuedAt, amount: canonical(amount), memo, uid, taskId }));
      const given = Buffer.from(proof);
      if (expected.length === given.length && timingSafeEqual(expected, given)) return;
    }
    throw new ApiError("This payment does not match the settlement.", "mismatch");
  }

  /** Call after verify. */
  assertFresh(payment: PiPayment): void {
    const age = Date.now() - Number(payment.metadata?.issuedAt);
    if (!(age <= TTL_MS)) throw new ApiError("This settlement expired. Start it again.", "expired");
  }
}
