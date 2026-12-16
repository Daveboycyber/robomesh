import { cleanId, piRequest, publicError, verifyPayment } from "./_lib/payments.mjs";
import { bindPaymentId, getIntent, getPaymentIntentId, saveIntent } from "./_lib/store.mjs";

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
    const boundIntent = await getPaymentIntentId(paymentId);
    if (boundIntent && boundIntent !== intentId) {
      throw new Error("Payment id is already bound to another settlement.");
    }
    const existing = await getIntent(intentId);
    if (existing?.status === "completed") {
      throw new Error("This settlement is already completed.");
    }
    if (existing?.paymentId && existing.paymentId !== paymentId) {
      throw new Error("This settlement is already bound to another payment.");
    }

    if (!payment?.status?.developer_approved) {
      await piRequest(`/payments/${encodeURIComponent(paymentId)}/approve`, { method: "POST" });
    }

    await bindPaymentId(paymentId, intentId);
    await saveIntent(intentId, {
      ...(existing || {}),
      intentId,
      taskId: payment.metadata.taskId || existing?.taskId || "",
      paymentId,
      status: "approved",
      approvedAt: existing?.approvedAt || Date.now(),
    });

    res.status(200).json({ ok: true, status: "approved", intentId });
  } catch (error) {
    res.status(400).json({ ok: false, error: publicError(error) });
  }
}
