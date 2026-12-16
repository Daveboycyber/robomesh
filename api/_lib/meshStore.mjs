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
