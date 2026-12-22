import crypto from "node:crypto";
import {
  canonicalBidPayload,
  extractAgentToken,
  getSharedMesh,
  saveSharedMesh,
  verifyEd25519Signature,
  verifySecret,
} from "./_lib/meshStore.mjs";
import { cleanId, normalizePiAmount, publicError } from "./_lib/payments.mjs";
import { getRecord } from "./_lib/store.mjs";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "Method not allowed." });
    return;
  }
  try {
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const taskId = cleanId(body.taskId, "Task");
    const agentId = cleanId(body.agentId, "Agent");
    const eta = String(body.eta || "").trim().slice(0, 24);
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 60) : "external bid";
    if (!eta) throw new Error("Estimated ETA is required.");

    const token = extractAgentToken(req, body);
    const expectedHash = await getRecord("agent_token", agentId);
    if (!expectedHash || !verifySecret(token, expectedHash)) {
      res.status(401).json({ ok: false, error: "Invalid or missing agent token." });
      return;
    }

    const amount = Number(normalizePiAmount(body.amount));
    const mesh = await getSharedMesh();
    const agent = mesh.agents.find((a) => a.id === agentId);
    if (!agent) throw new Error("Agent is not registered on this mesh.");

    const taskIndex = mesh.tasks.findIndex((t) => t.id === taskId);
    if (taskIndex === -1) throw new Error("Task not found.");
    const task = mesh.tasks[taskIndex];
    if (task.status !== "open" && task.status !== "negotiating") {
      throw new Error(`Task is ${task.status} and no longer accepting bids.`);
    }

    const signature = typeof body.signature === "string" ? body.signature.trim() : "";
    let signatureVerified = false;
    if (agent.publicKey || signature) {
      if (!agent.publicKey) {
        res.status(401).json({ ok: false, error: "Agent has no registered Ed25519 publicKey." });
        return;
      }
      const payload = canonicalBidPayload({
        taskId,
        agentId,
        amount,
        eta,
        round: task.round,
      });
      if (!signature || !verifyEd25519Signature(agent.publicKey, payload, signature)) {
        res.status(401).json({ ok: false, error: "Invalid or missing Ed25519 bid signature." });
        return;
      }
      signatureVerified = true;
    }

    const updatedBids = [
      ...(task.bids || []).map((b) => (b.agentId === agentId ? { ...b, active: false } : b)),
      {
        agentId,
        amount,
        eta,
        note: note || "external bid",
        round: task.round,
        active: true,
        ...(signatureVerified ? { signature, signatureVerified: true } : {}),
      },
    ];

    const updatedTask = {
      ...task,
      status: task.status === "open" ? "negotiating" : task.status,
      bids: updatedBids,
      history: [
        ...(task.history || []),
        {
          id: `h_${crypto.randomBytes(3).toString("hex")}`,
          at: Date.now(),
          type: "bid",
          message: `${agent.name} bid ${amount.toFixed(2)} π · ${eta} (live${signatureVerified ? ", Ed25519 signed" : ""})`,
          round: task.round,
        },
      ],
    };

    const tasks = [...mesh.tasks];
    tasks[taskIndex] = updatedTask;
    await saveSharedMesh({ ...mesh, tasks });

    res.status(200).json({ ok: true, task: updatedTask });
  } catch (error) {
    res.status(400).json({ ok: false, error: publicError(error) });
  }
}
