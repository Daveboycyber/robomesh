import { recordSettlement } from "./_lib/reputation.mjs";
import { cleanId, piRequest, publicError, verifyPayment } from "./_lib/payments.mjs";
import {
  bindPaymentId,
  bindTxid,
  getIntent,
  getPaymentIntentId,
  getTxidIntentId,
  saveIntent,
} from "./_lib/store.mjs";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "Method not allowed." });
    return;
  }
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const paymentId = cleanId(body.paymentId, "Payment");
    const txid = cleanId(body.txid, "Transaction");
    const payment = await piRequest(`/payments/${encodeURIComponent(paymentId)}`);
    const problem = verifyPayment(payment);
    if (problem) throw new Error(problem);

    const chainTx = payment?.transaction?.txid;
    if (chainTx && chainTx !== txid) throw new Error("Transaction id does not match this payment.");

    const intentId = payment.metadata.intentId;
    const boundIntent = await getPaymentIntentId(paymentId);
    if (boundIntent && boundIntent !== intentId) {
      throw new Error("Payment id is already bound to another settlement.");
    }
    const txOwner = await getTxidIntentId(txid);
    if (txOwner && txOwner !== intentId) {
      throw new Error("Transaction id has already been used for another settlement.");
    }
    const existing = await getIntent(intentId);
    if (existing?.paymentId && existing.paymentId !== paymentId) {
      throw new Error("This settlement is already bound to another payment.");
    }

    const already = Boolean(payment?.status?.developer_completed || existing?.status === "completed");
    if (!payment?.status?.developer_completed) {
      await piRequest(`/payments/${encodeURIComponent(paymentId)}/complete`, {
        method: "POST",
        body: { txid },
      });
    }

    await bindPaymentId(paymentId, intentId);
    await bindTxid(txid, intentId);
    const taskId = payment.metadata.taskId || existing?.taskId || "";
    const amount = Number(payment.amount);
    await saveIntent(intentId, {
      ...(existing || {}),
      intentId,
      taskId,
      paymentId,
      txid,
      amount,
      status: "completed",
      completedAt: existing?.completedAt || Date.now(),
    });

    let settlement = null;
    if (taskId) {
      const recorded = await recordSettlement({
        taskId,
        amount,
        txid,
        intentId,
        awardedAgent: existing?.awardedAgent,
        split: existing?.split,
      });
      settlement = {
        applied: recorded.applied,
        reason: recorded.reason || null,
        split: recorded.split || null,
        reputation: recorded.reputation || null,
      };
    }

    res.status(200).json({
      ok: true,
      fulfilled: true,
      already,
      intentId,
      taskId: taskId || undefined,
      amount,
      txid,
      settlement,
    });
  } catch (error) {
    res.status(400).json({ ok: false, error: publicError(error) });
  }
}
