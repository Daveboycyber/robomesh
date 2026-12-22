import { randomBytes } from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { ApiError } from "../common/api-error.js";
import { MeshService } from "../mesh/mesh.service.js";
import type { Payout } from "../mesh/mesh.types.js";
import { PiClient } from "../pi/pi.client.js";
import { Store } from "../store/store.js";
import { buildPayment, lookUp, submit, walletAddress } from "./stellar.js";

const KEEP = 365 * 86400;
const LOCK_S = 120;
const BATCH = 10;

export const payoutsEnabled = () => process.env.PAYOUTS_ENABLED?.trim() === "true";

/** What anyone may see of a payout: not who is paid, and not the signed transaction. */
export const publicPayout = ({ uid: _, tx, ...p }: Payout) => ({ ...p, txHash: tx?.hash ?? null });

/**
 * Sends what RoboMesh owes, from the app wallet, as Pi app-to-user payments. Nothing is sent unless
 * PAYOUTS_ENABLED is "true", so a payout can wait in the queue until the wallet is ready.
 *
 * Each step is written down before the next one starts. A transaction is saved before it is sent,
 * and only rebuilt once it has expired without landing, so a crash or a retry never pays twice.
 */
@Injectable()
export class PayoutsService {
  private readonly log = new Logger("Payouts");

  constructor(
    @Inject(Store) private readonly store: Store,
    @Inject(PiClient) private readonly pi: PiClient,
    @Inject(MeshService) private readonly mesh: MeshService,
  ) {}

  status() {
    return { enabled: payoutsEnabled(), wallet: walletAddress(), network: process.env.PI_NETWORK?.trim() || null };
  }

  async list() {
    return { ...this.status(), payouts: (await this.store.newest<Payout>("payout", 500)).map(publicPayout) };
  }

  async retry(id: string) {
    const payout = await this.store.update<Payout>(`payout:${id}`, KEEP, (p) => {
      if (p.state !== "failed") throw new ApiError(`This payout is ${p.state}, not failed.`, "conflict");
      return { ...p, state: "queued", note: null, updated: Date.now() };
    });
    if (!payout) throw new ApiError("There is no such payout.", "gone");
    return { payout: publicPayout(payout) };
  }

  /** Send up to a few payouts that are due. Safe to call from several places at once. */
  async run() {
    if (!payoutsEnabled()) return { enabled: false, sent: 0, waiting: 0, failed: 0 };
    const due = (await this.store.newest<Payout>("payout", 500))
      .filter((p) => p.state === "queued" || p.state === "sending" || p.state === "waiting-owner")
      .slice(0, BATCH);
    const tally = { enabled: true, sent: 0, waiting: 0, failed: 0 };
    for (const p of due) {
      const state = await this.send(p.id).catch((error: unknown) => {
        this.log.warn(`Payout ${p.id}: ${error instanceof ApiError ? error.message : "failed"}`);
        return "error" as const;
      });
      if (state === "sent") tally.sent++;
      else if (state === "failed") tally.failed++;
      else tally.waiting++;
    }
    return tally;
  }

  private save(id: string, change: Partial<Payout>) {
    return this.store.update<Payout>(`payout:${id}`, KEEP, (p) => ({ ...p, ...change, updated: Date.now() }));
  }

  private async send(id: string): Promise<Payout["state"] | "busy"> {
    const mark = randomBytes(8).toString("hex");
    if ((await this.store.claim(`payoutlock:${id}`, mark, LOCK_S)) !== mark) return "busy";
    try {
      let p = await this.store.get<Payout>(`payout:${id}`);
      if (!p || !["queued", "sending", "waiting-owner"].includes(p.state)) return p?.state ?? "failed";

      const uid = p.kind === "refund" ? p.uid : (await this.mesh.profile(p.agentId ?? ""))?.owner?.uid ?? null;
      if (!uid) {
        if (p.state !== "waiting-owner") await this.save(id, { state: "waiting-owner", note: "Waiting for the agent's owner to claim it." });
        return "waiting-owner";
      }

      // 1. Ask Pi for the payment, or find the one asked for before a crash.
      if (!p.paymentId) {
        const paymentId = await this.open(p, uid);
        p = (await this.save(id, { paymentId, state: "sending", note: null }))!;
      }
      const payment = await this.pi.payment(p.paymentId!);
      if (!payment) throw new ApiError("Pi does not know this payout.", "mismatch");
      if (payment.status?.cancelled || payment.status?.user_cancelled) {
        await this.save(id, { state: "failed", paymentId: null, tx: null, note: "Pi cancelled the payment. Retry to open a new one." });
        return "failed";
      }
      if (payment.status?.developer_completed) return this.done(id, payment.transaction?.txid ?? p.txid);
      if (payment.transaction?.txid) return this.complete(id, p.paymentId!, payment.transaction.txid);

      // 2. A transaction built before: did it land?
      if (p.tx) {
        const seen = await lookUp(p.tx.hash);
        if (seen === "landed") return this.complete(id, p.paymentId!, p.tx.hash);
        if (seen === "missing" && Date.now() < p.tx.until + 30_000) {
          await submit(p.tx.xdr).catch((error: unknown) => { if (!(error instanceof ApiError && error.code === "rejected")) throw error; });
          return (await lookUp(p.tx.hash)) === "landed" ? this.complete(id, p.paymentId!, p.tx.hash) : "sending";
        }
        // Expired without landing, or failed on the chain: safe to build a new one.
      }

      // 3. Build, save, then send.
      if (!payment.to_address) throw new ApiError("Pi did not say where to send this payout.", "mismatch");
      const tx = await buildPayment(payment.to_address, p.amount, p.paymentId!);
      await this.save(id, { tx });
      try {
        await submit(tx.xdr);
      } catch (error) {
        if (error instanceof ApiError && error.code === "rejected") {
          await this.save(id, { state: "failed", tx: null, note: error.message });
          return "failed";
        }
        throw error; // It may still land: the saved transaction is checked next time.
      }
      return this.complete(id, p.paymentId!, tx.hash);
    } finally {
      await this.store.remove(`payoutlock:${id}`).catch(() => undefined);
    }
  }

  private async open(p: Payout, uid: string): Promise<string> {
    const metadata = { payoutId: p.id, taskId: p.taskId };
    try {
      const made = await this.pi.createPayout({ amount: p.amount, memo: p.memo, metadata, uid });
      if (!made?.identifier) throw new ApiError("Pi did not return a payment id.", "unreachable", true);
      return made.identifier;
    } catch (error) {
      // Pi allows one open payout per user. If it is this one, from before a crash, carry on with it.
      const mine = (await this.pi.openPayouts().catch(() => [])).find((x) => x.metadata?.payoutId === p.id);
      if (mine?.identifier) return mine.identifier;
      throw error;
    }
  }

  private async complete(id: string, paymentId: string, txid: string) {
    await this.pi.act(paymentId, "complete", (x) => !!x?.status?.developer_completed, { txid });
    return this.done(id, txid);
  }

  private async done(id: string, txid: string | null) {
    await this.save(id, { state: "sent", txid, note: null });
    return "sent" as const;
  }
}
