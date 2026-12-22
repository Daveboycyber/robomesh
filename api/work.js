import crypto from "node:crypto";
import {
  canonicalWorkPayload,
  computeProofDigest,
  extractAgentToken,
  getSharedMesh,
  saveSharedMesh,
  verifyEd25519Signature,
  verifySecret,
} from "./_lib/meshStore.mjs";
import { cleanId, publicError } from "./_lib/payments.mjs";
import { getRecord } from "./_lib/store.mjs";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "Method not allowed." });
    return;
  }
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const taskId = cleanId(body.taskId, "Task");
    const summary = String(body.summary || "").trim().slice(0, 160);
    const telemetry = typeof body.telemetry === "string" ? body.telemetry.trim().slice(0, 200) : "";
    const outputHash = typeof body.outputHash === "string" ? body.outputHash.trim().slice(0, 128) : "";
    if (!summary) throw new Error("Completion summary is required.");

    const mesh = await getSharedMesh();
    const taskIndex = mesh.tasks.findIndex((t) => t.id === taskId);
    if (taskIndex === -1) throw new Error("Task not found.");
    const task = mesh.tasks[taskIndex];
    if (task.status !== "working" && task.status !== "awarded") {
      throw new Error(`Task is ${task.status}; execution proof is only accepted while working.`);
    }
    if (!task.awardedTo) throw new Error("Task has no awarded agent.");

    const worker = mesh.agents.find((a) => a.id === task.awardedTo);
    const token = extractAgentToken(req, body);
    const signature = typeof body.signature === "string" ? body.signature.trim() : "";
    let source = "operator";
    let signatureVerified = false;

    if (token) {
      const expectedHash = await getRecord("agent_token", task.awardedTo);
      if (!expectedHash || !verifySecret(token, expectedHash)) {
        res.status(401).json({ ok: false, error: "Invalid agent token for awarded worker." });
        return;
      }
      source = "external";
    } else if (worker?.source === "external" && body.operatorAttest !== true) {
      res.status(401).json({
        ok: false,
        error: "External worker requires agentToken to submit execution proof.",
      });
      return;
    }

    if ((source === "external" && worker?.publicKey) || signature) {
      if (!worker?.publicKey) {
        res.status(401).json({ ok: false, error: "Awarded worker has no registered Ed25519 publicKey." });
        return;
      }
      const payload = canonicalWorkPayload({
        taskId,
        agentId: task.awardedTo,
        summary,
        telemetry,
        outputHash,
      });
      if (!signature || !verifyEd25519Signature(worker.publicKey, payload, signature)) {
        res.status(401).json({ ok: false, error: "Invalid or missing Ed25519 execution proof signature." });
        return;
      }
      signatureVerified = true;
    }

    const verifiedAt = Date.now();
    const proofDigest = computeProofDigest({
      taskId,
      agentId: task.awardedTo,
      summary,
      telemetry,
      outputHash,
      verifiedAt,
    });

    const executionProof = {
      agentId: task.awardedTo,
      summary,
      ...(telemetry ? { telemetry } : {}),
      ...(outputHash ? { outputHash } : {}),
      proofDigest,
      verifiedAt,
      source,
      ...(signatureVerified
        ? {
            signature,
            signatureVerified: true,
            ...(worker?.keyFingerprint ? { keyFingerprint: worker.keyFingerprint } : {}),
          }
        : {}),
    };

    const updatedTask = {
      ...task,
      status: "verified",
      executionProof,
      history: [
        ...(task.history || []),
        {
          id: `h_${crypto.randomBytes(3).toString("hex")}`,
          at: verifiedAt,
          type: "attest",
          message: `Execution verified (${proofDigest.slice(0, 10)}…${signatureVerified ? ", Ed25519 signed" : ""}): ${summary}`,
          round: task.round,
        },
      ],
    };

    const tasks = [...mesh.tasks];
    tasks[taskIndex] = updatedTask;
    await saveSharedMesh({ ...mesh, tasks });

    res.status(200).json({ ok: true, task: updatedTask, executionProof });
  } catch (error) {
    res.status(400).json({ ok: false, error: publicError(error) });
  }
}
