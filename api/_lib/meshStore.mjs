import crypto from "node:crypto";
import { createSeedData } from "../../src/data/seed.mjs";
import { getRecord, setRecord } from "./store.mjs";

const MESH_KEY = "global";

export function reconcileStatuses(agents, tasks) {
  const workingIds = new Set();
  const negotiatingIds = new Set();

  for (const task of tasks) {
    if ((task.status === "working" || task.status === "awarded") && task.awardedTo) {
      workingIds.add(task.awardedTo);
    } else if (task.status === "open" || task.status === "negotiating") {
      for (const bid of task.bids || []) {
        if (bid.active) negotiatingIds.add(bid.agentId);
      }
    }
  }

  return agents.map((agent) => {
    if (agent.status === "offline") return agent;
    const nextStatus = workingIds.has(agent.id)
      ? "working"
      : negotiatingIds.has(agent.id)
        ? "negotiating"
        : "idle";
    return agent.status === nextStatus ? agent : { ...agent, status: nextStatus };
  });
}

export async function getSharedMesh() {
  const existing = await getRecord("mesh", MESH_KEY);
  if (existing && Array.isArray(existing.agents) && Array.isArray(existing.tasks)) {
    return existing;
  }
  const seed = createSeedData();
  const initial = {
    agents: reconcileStatuses(seed.agents, seed.tasks),
    tasks: seed.tasks,
    ledger: seed.ledger,
    updatedAt: Date.now(),
  };
  await setRecord("mesh", MESH_KEY, initial);
  return initial;
}

export async function saveSharedMesh(mesh) {
  const next = {
    agents: reconcileStatuses(mesh.agents || [], mesh.tasks || []),
    tasks: mesh.tasks || [],
    ledger: mesh.ledger || [],
    updatedAt: Date.now(),
  };
  await setRecord("mesh", MESH_KEY, next);
  return next;
}

export async function resetSharedMesh() {
  const seed = createSeedData();
  return saveSharedMesh({
    agents: seed.agents,
    tasks: seed.tasks,
    ledger: seed.ledger,
  });
}

export function hashSecret(secret) {
  return crypto.createHash("sha256").update(String(secret || "")).digest("hex");
}

export function verifySecret(secret, expectedHash) {
  if (!secret || !expectedHash) return false;
  const actual = Buffer.from(hashSecret(secret));
  const expected = Buffer.from(String(expectedHash));
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

export function extractAgentToken(req, body) {
  const auth = req?.headers?.authorization || req?.headers?.Authorization;
  if (typeof auth === "string" && auth.toLowerCase().startsWith("bearer ")) {
    return auth.slice(7).trim();
  }
  return typeof body?.agentToken === "string" ? body.agentToken.trim() : "";
}

export function computeProofDigest(input) {
  const canonical = JSON.stringify({
    taskId: String(input.taskId || ""),
    agentId: String(input.agentId || ""),
    summary: String(input.summary || ""),
    telemetry: String(input.telemetry || ""),
    outputHash: String(input.outputHash || ""),
    verifiedAt: Number(input.verifiedAt || 0),
  });
  return crypto.createHash("sha256").update(canonical).digest("hex");
}

export function parseCapabilities(raw) {
  const list = Array.isArray(raw)
    ? raw
    : String(raw || "")
        .split(/[,\s]+/)
        .filter(Boolean);
  const cleaned = list
    .map((c) => String(c).trim().toLowerCase().slice(0, 32))
    .filter(Boolean);
  return cleaned.length ? Array.from(new Set(cleaned)).slice(0, 12) : ["general"];
}

export function normalizeEd25519PublicKey(raw) {
  if (typeof raw !== "string" || !raw.trim()) {
    throw new Error("Ed25519 publicKey must be a non-empty string.");
  }
  const trimmed = raw.trim();
  let keyObj;
  try {
    if (trimmed.includes("BEGIN PUBLIC KEY")) {
      keyObj = crypto.createPublicKey(trimmed);
    } else {
      const der = Buffer.from(trimmed, "base64");
      keyObj = crypto.createPublicKey({ key: der, format: "der", type: "spki" });
    }
  } catch {
    throw new Error("Invalid Ed25519 publicKey format (expected SPKI PEM or base64 DER).");
  }
  if (keyObj.asymmetricKeyType !== "ed25519") {
    throw new Error("Machine publicKey must use the Ed25519 curve.");
  }
  return keyObj.export({ format: "pem", type: "spki" }).toString().trim();
}

export function fingerprintPublicKey(publicKeyPem) {
  return crypto
    .createHash("sha256")
    .update(String(publicKeyPem || "").trim())
    .digest("hex")
    .slice(0, 16);
}

export function canonicalBidPayload({ taskId, agentId, amount, eta, round }) {
  return JSON.stringify({
    type: "robomesh.bid.v1",
    taskId: String(taskId || ""),
    agentId: String(agentId || ""),
    amount: Number(amount),
    eta: String(eta || ""),
    round: Number(round || 1),
  });
}

export function canonicalWorkPayload({ taskId, agentId, summary, telemetry, outputHash }) {
  return JSON.stringify({
    type: "robomesh.work.v1",
    taskId: String(taskId || ""),
    agentId: String(agentId || ""),
    summary: String(summary || ""),
    telemetry: String(telemetry || ""),
    outputHash: String(outputHash || ""),
  });
}

export function verifyEd25519Signature(publicKeyPem, payload, signatureB64) {
  if (!publicKeyPem || typeof signatureB64 !== "string" || !signatureB64.trim()) {
    return false;
  }
  try {
    const keyObj = crypto.createPublicKey(publicKeyPem);
    if (keyObj.asymmetricKeyType !== "ed25519") return false;
    const sigBuf = Buffer.from(signatureB64.trim(), "base64");
    if (sigBuf.length !== 64) return false;
    return crypto.verify(null, Buffer.from(String(payload), "utf8"), keyObj, sigBuf);
  } catch {
    return false;
  }
}
