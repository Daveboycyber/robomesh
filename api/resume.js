import { recordSettlement } from "./_lib/reputation.mjs";
import { cleanId, piRequest, publicError, verifyPayment } from "./_lib/payments.mjs";
import { bindPaymentId, bindTxid, getIntent, saveIntent } from "./_lib/store.mjs";

async function recordIfPossible(existing, taskId, amount, txid, intentId) {
  if (!taskId) return null;
  const recorded = await recordSettlement({
    taskId,
    amount,
    txid,
    intentId,
    awardedAgent: existing?.awardedAgent,
    split: existing?.split,
  });
  return {
    applied: recorded.applied,
    reason: recorded.reason || null,
    split: recorded.split || null,
    reputation: recorded.reputation || null,
  };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "Method not allowed." });
    return;
  }
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const paymentId = cleanId(body.paymentId, "Payment");
    const payment = await piRequest(`/payments/${encodeURIComponent(paymentId)}`);
    const problem = verifyPayment(payment);
    if (problem) throw new Error(problem);

    const intentId = payment.metadata.intentId;
    const existing = await getIntent(intentId);
    const taskId = payment.metadata.taskId || existing?.taskId || undefined;
    const amount = Number(payment.amount);

    if (payment?.status?.developer_completed) {
      const txid = payment?.transaction?.txid || existing?.txid;
      await bindPaymentId(paymentId, intentId);
      if (txid) await bindTxid(txid, intentId);
      await saveIntent(intentId, {
        ...(existing || {}),
        intentId,
        taskId: taskId || "",
        paymentId,
        txid,
        amount,
        status: "completed",
        completedAt: existing?.completedAt || Date.now(),
      });
      const settlement = await recordIfPossible(existing, taskId, amount, txid, intentId);
      res.status(200).json({
        ok: true,
        fulfilled: true,
        already: true,
        intentId,
        taskId,
        amount,
        txid,
        settlement,
      });
      return;
    }

    if (!payment?.status?.developer_approved) {
      await piRequest(`/payments/${encodeURIComponent(paymentId)}/approve`, { method: "POST" });
    }
    await bindPaymentId(paymentId, intentId);

    const txid = body.txid || payment?.transaction?.txid;
    if (!txid) {
      await saveIntent(intentId, {
        ...(existing || {}),
        intentId,
        taskId: taskId || "",
        paymentId,
        amount,
        status: "approved",
        approvedAt: existing?.approvedAt || Date.now(),
      });
      res.status(200).json({ ok: true, fulfilled: false, intentId, taskId, amount });
      return;
    }

    await piRequest(`/payments/${encodeURIComponent(paymentId)}/complete`, {
      method: "POST",
      body: { txid },
    });
    await bindTxid(txid, intentId);
    await saveIntent(intentId, {
      ...(existing || {}),
      intentId,
      taskId: taskId || "",
      paymentId,
      txid,
      amount,
      status: "completed",
      completedAt: existing?.completedAt || Date.now(),
    });
    const settlement = await recordIfPossible(existing, taskId, amount, txid, intentId);

    res.status(200).json({
      ok: true,
      fulfilled: true,
      intentId,
      taskId,
      amount,
      txid,
      settlement,
    });
  } catch (error) {
    res.status(400).json({ ok: false, error: publicError(error) });
  }
}
