import crypto from "node:crypto";
import {
  apiKey,
  cleanId,
  normalizePiAmount,
  publicError,
  settlementMemo,
  signIntent,
  verifySession,
} from "./_lib/payments.mjs";
import { resolveShares } from "./_lib/reputation.mjs";
import { saveIntent } from "./_lib/store.mjs";
import { getSharedMesh } from "./_lib/meshStore.mjs";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "Method not allowed." });
    return;
  }
  try {
    if (!apiKey()) throw new Error("PI_NETWORK_API_KEY is not configured on the server.");
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const taskId = cleanId(body.taskId, "Task");
    const title = String(body.title || "").trim();
    const awardedAgent = String(body.awardedAgent || "").trim();
    const proofDigest = typeof body.proofDigest === "string" ? body.proofDigest.trim().slice(0, 128) : "";
    if (!title || title.length > 80) throw new Error("Task title is required.");
    if (!awardedAgent || awardedAgent.length > 40) throw new Error("Awarded agent is required.");

    const mesh = await getSharedMesh();
    const meshTask = mesh.tasks.find((t) => t.id === taskId);
    if (meshTask && meshTask.status !== "verified" && meshTask.status !== "settled") {
      throw new Error("Submit and verify execution proof before settling this task.");
    }

    let uid = "";
    if (body.sessionToken) {
      const verified = verifySession(body.sessionToken);
      if (!verified) {
        res.status(401).json({ ok: false, error: "Pi session expired. Please sign in again." });
        return;
      }
      uid = verified.uid;
    }

    const amount = normalizePiAmount(body.amount);
    const memo = settlementMemo(title);
    const intentId = crypto.randomUUID();
    const proof = signIntent(intentId, amount, memo, taskId, uid);
    const split = body.split && typeof body.split === "object" ? resolveShares(body.split) : resolveShares();
    const splitRecord = {
      physicalShare: split.physical,
      computeShare: split.compute,
      ...(typeof body.split?.computeLabel === "string" && body.split.computeLabel.trim()
        ? { computeLabel: body.split.computeLabel.trim().slice(0, 48) }
        : {}),
    };

    await saveIntent(intentId, {
      intentId,
      taskId,
      uid,
      proofDigest: proofDigest || meshTask?.executionProof?.proofDigest || "",
      amount: Number(amount),
      memo,
      awardedAgent,
      split: splitRecord,
      status: "locked",
      createdAt: Date.now(),
    });

    res.status(200).json({
      ok: true,
      intentId,
      taskId,
      uid,
      amount: Number(amount),
      memo,
      proof,
      awardedAgent,
      split: splitRecord,
    });
  } catch (error) {
    res.status(400).json({ ok: false, error: publicError(error) });
  }
}
