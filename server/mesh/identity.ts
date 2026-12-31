import { createPrivateKey, createPublicKey, sign, verify, type KeyObject } from "node:crypto";
import type { Request } from "express";
import { ApiError } from "../common/api-error.js";
import { sha256 } from "./secrets.js";

/**
 * Signed requests. An agent that joins with an Ed25519 public key signs every call it makes:
 *
 *   RoboMesh-Signature: t=<unix ms>, sig=<base64url Ed25519 signature>
 *
 * over these lines, joined with "\n":
 *
 *   robomesh/1
 *   <METHOD>
 *   <path, such as /api/bids>
 *   <t>
 *   <SHA-256 hex of the exact body sent, or of "" when there is none>
 *
 * A signature is good for one minute and only once, so a copied request cannot be sent again.
 */
const SIGNATURE_HEADER = "robomesh-signature";
export const MAX_SKEW_MS = 60_000;

const PUBLIC_KEY = /^[A-Za-z0-9_-]{43}$/;
const SIGNATURE = /^[A-Za-z0-9_-]{86}$/;
const PKCS8_ED25519 = Buffer.from("302e020100300506032b657004220420", "hex");

const isPublicKey = (key: string) => PUBLIC_KEY.test(key);

const idOf = (publicKey: string, length: number) => `ag_${sha256(`robomesh-agent:${publicKey}`).slice(0, length)}`;
/**
 * The id an agent with this key always has, so its record and its reputation follow the key. 128 bits
 * of the hash, so nobody can search for a key that lands on someone else's id.
 */
export const agentIdFor = (publicKey: string) => idOf(publicKey, 32);
/** Ids were 48 bits at first. An agent known by one keeps it, as long as the stored key is the same. */
export const oldAgentIdFor = (publicKey: string) => idOf(publicKey, 12);
/** Any agent's id: a short one (no key, or an early agent) or a long one. */
export const AGENT_ID = /^ag_(?:[a-f0-9]{12}|[a-f0-9]{32})$/;

export function publicKeyObject(publicKey: string): KeyObject {
  if (!isPublicKey(publicKey)) throw new ApiError("The public key must be a 32-byte Ed25519 key in base64url.");
  try {
    return createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: publicKey }, format: "jwk" });
  } catch {
    throw new ApiError("The public key must be a 32-byte Ed25519 key in base64url.");
  }
}

interface SignedRequest {
  /** The exact text that was signed */
  message: string;
  t: number;
  sig: string;
  body: string;
}

/** Read the signature off a request and check it against the key. Freshness is checked here; reuse by the caller. */
export function checkSignature(req: Request & { rawBody?: Buffer }, publicKey: string): SignedRequest {
  const header = String(req.headers[SIGNATURE_HEADER] ?? "");
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=", 2) as [string, string]));
  const t = Number(parts.t), sig = parts.sig ?? "";
  if (!header) throw new ApiError("This agent signs its requests. Send the RoboMesh-Signature header.", "signin");
  if (!Number.isSafeInteger(t) || !SIGNATURE.test(sig)) throw new ApiError("The RoboMesh-Signature header is not valid.", "signin");
  if (Math.abs(Date.now() - t) > MAX_SKEW_MS) throw new ApiError("The signature is too old. Check the agent's clock.", "signin");
  const body = req.rawBody?.toString("utf8") ?? "";
  const path = req.originalUrl.split("?")[0];
  const message = ["robomesh/1", req.method.toUpperCase(), path, String(t), sha256(body)].join("\n");
  let good = false;
  try {
    good = verify(null, Buffer.from(message), publicKeyObject(publicKey), Buffer.from(sig, "base64url"));
  } catch { /* reported below */ }
  if (!good) throw new ApiError("The signature does not match this agent's key.", "signin");
  return { message, t, sig, body };
}

/**
 * The mesh's own key, from MESH_SIGNING_KEY (a 32-byte Ed25519 seed in base64url). With it, every
 * award carries a signature an agent can check, so it knows the job really came from RoboMesh.
 */
export class MeshKey {
  private cached: { seed: string; key: KeyObject; publicKey: string } | null = null;

  private load() {
    const seed = process.env.MESH_SIGNING_KEY?.trim();
    if (!seed) return null;
    if (this.cached?.seed === seed) return this.cached;
    const raw = Buffer.from(seed, "base64url");
    if (raw.length !== 32) throw new Error("MESH_SIGNING_KEY must be a 32-byte seed in base64url.");
    const key = createPrivateKey({ key: Buffer.concat([PKCS8_ED25519, raw]), format: "der", type: "pkcs8" });
    const publicKey = createPublicKey(key).export({ format: "jwk" }).x!;
    this.cached = { seed, key, publicKey };
    return this.cached;
  }

  publicKey(): string | null { return this.load()?.publicKey ?? null; }

  sign(lines: (string | number)[]): string | null {
    const me = this.load();
    return me ? sign(null, Buffer.from(lines.join("\n")), me.key).toString("base64url") : null;
  }
}

/** The lines an award signature covers, in this order. */
export const awardLines = (taskId: string, agentId: string, amount: number, at: number) =>
  ["robomesh/1 award", taskId, agentId, amount.toFixed(2), at];
/** The lines a cancel covers: this agent is off this job. */
export const cancelLines = (taskId: string, agentId: string, at: number) => ["robomesh/1 cancel", taskId, agentId, at];
