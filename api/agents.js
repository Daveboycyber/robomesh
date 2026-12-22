import crypto from "node:crypto";
import {
  fingerprintPublicKey,
  getSharedMesh,
  hashSecret,
  normalizeEd25519PublicKey,
  parseCapabilities,
  saveSharedMesh,
} from "./_lib/meshStore.mjs";
import { publicError } from "./_lib/payments.mjs";
import { setRecord } from "./_lib/store.mjs";

function parseQuery(req) {
  if (req.query && typeof req.query === "object") return req.query;
  const rawUrl = String(req.url || "");
  const qIdx = rawUrl.indexOf("?");
  if (qIdx === -1) return {};
  return Object.fromEntries(new URLSearchParams(rawUrl.slice(qIdx + 1)));
}

export default async function handler(req, res) {
  try {
    if (req.method === "GET") {
      const mesh = await getSharedMesh();
      const query = parseQuery(req);
      const capability =
        typeof query.capability === "string" ? query.capability.trim().toLowerCase() : "";
      const agents = capability
        ? mesh.agents.filter((a) =>
            (a.capabilities || []).some((c) => c.toLowerCase().includes(capability))
          )
        : mesh.agents;
      res.status(200).json({ ok: true, agents });
      return;
    }

    if (req.method === "POST") {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const name = String(body.name || "").trim().slice(0, 48);
      const maker = String(body.maker || "").trim().slice(0, 48);
      const role = String(body.role || "").trim().slice(0, 64);
      const endpoint = typeof body.endpoint === "string" ? body.endpoint.trim().slice(0, 200) : "";

      if (!name || !maker || !role) {
        throw new Error("Agent name, maker, and role are required.");
      }

      let publicKey = "";
      let keyFingerprint = "";
      if (body.publicKey !== undefined && body.publicKey !== null && String(body.publicKey).trim() !== "") {
        publicKey = normalizeEd25519PublicKey(body.publicKey);
        keyFingerprint = fingerprintPublicKey(publicKey);
      }

      const id = `ext_${crypto.randomBytes(4).toString("hex")}`;
      const agentToken = `rm_${crypto.randomBytes(18).toString("hex")}`;
      await setRecord("agent_token", id, hashSecret(agentToken));

      const mesh = await getSharedMesh();
      const agent = {
        id,
        name,
        maker,
        role,
        capabilities: parseCapabilities(body.capabilities),
        status: "idle",
        x: Math.round(14 + Math.random() * 72),
        y: Math.round(16 + Math.random() * 68),
        reputation: 4.5,
        source: "external",
        ...(endpoint ? { endpoint } : {}),
        ...(publicKey
          ? { publicKey, keyFingerprint, identityVerified: true }
          : {}),
      };

      await saveSharedMesh({
        ...mesh,
        agents: [...mesh.agents, agent],
      });

      res.status(201).json({ ok: true, agent, agentToken });
      return;
    }

    res.status(405).json({ ok: false, error: "Method not allowed." });
  } catch (error) {
    res.status(400).json({ ok: false, error: publicError(error) });
  }
}
