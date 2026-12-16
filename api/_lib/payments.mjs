import crypto from "node:crypto";

export const MEMO_PREFIX = "RoboMesh settlement";
const MAX_PI = 10000;
const SESSION_TTL_MS = 1000 * 60 * 60 * 24;

export function apiKey() {
  const value = process.env.PI_NETWORK_API_KEY?.trim();
  return value || null;
}

export function isSandboxMode() {
  return process.env.PI_SANDBOX === "true";
}

export function normalizePiAmount(value) {
  const n = typeof value === "number" ? value : Number(String(value ?? "").trim());
  if (!Number.isFinite(n) || n <= 0 || n > MAX_PI) {
    throw new Error("Amount must be a positive Pi value up to 10000.");
  }
  const scaled = Math.round(n * 1e7) / 1e7;
  const fixed = scaled.toFixed(7).replace(/\.?0+$/, "");
  if (!/^\d+(\.\d{1,7})?$/.test(fixed) || Number(fixed) <= 0) {
    throw new Error("Amount must be a positive Pi value up to 10000.");
  }
  return fixed;
}

export function settlementMemo(title) {
  const clean = String(title || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 48);
  if (!clean) throw new Error("Task title is required.");
  return `${MEMO_PREFIX}: ${clean}`.slice(0, 100);
}

export function signIntent(intentId, amount, memo, taskId = "", uid = "") {
  const key = apiKey();
  if (!key) throw new Error("PI_NETWORK_API_KEY is not configured on the server.");
  return crypto
    .createHmac("sha256", key)
    .update(`${intentId}|${amount}|${memo}|${taskId}|${uid}`)
    .digest("hex");
}

function timingSafeHexEqual(aHex, bHex) {
  const a = Buffer.from(String(aHex || ""));
  const b = Buffer.from(String(bHex || ""));
  return a.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function signSession(uid, username) {
  const key = apiKey();
  if (!key) return null;
  const cleanUid = String(uid || "").trim();
  const cleanUser = String(username || "").trim();
  if (!cleanUid || !cleanUser) return null;
  const payload = Buffer.from(
    JSON.stringify({ uid: cleanUid, username: cleanUser, iat: Date.now() }),
    "utf8"
  ).toString("base64url");
  const sig = crypto.createHmac("sha256", key).update(`session|${payload}`).digest("hex");
  return `${payload}.${sig}`;
}

export function verifySession(token) {
  const key = apiKey();
  if (!key || typeof token !== "string") return null;
  const dot = token.indexOf(".");
  if (dot <= 0) return null;
  const payload = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = crypto.createHmac("sha256", key).update(`session|${payload}`).digest("hex");
  if (!timingSafeHexEqual(expected, sig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (
      !parsed ||
      typeof parsed.uid !== "string" ||
      typeof parsed.username !== "string" ||
      typeof parsed.iat !== "number"
    ) {
      return null;
    }
    if (Date.now() - parsed.iat > SESSION_TTL_MS) return null;
    return { uid: parsed.uid, username: parsed.username };
  } catch {
    return null;
  }
}

export function verifyPayment(payment) {
  if (payment?.status?.cancelled || payment?.status?.user_cancelled) {
    return "This Pi payment was cancelled.";
  }
  const intentId = payment?.metadata?.intentId;
  const proof = payment?.metadata?.proof;
  const taskId = typeof payment?.metadata?.taskId === "string" ? payment.metadata.taskId : "";
  const uid = typeof payment?.metadata?.uid === "string" ? payment.metadata.uid : "";
  if (typeof intentId !== "string" || typeof proof !== "string") {
    return "Payment does not match this settlement.";
  }
  let amount;
  try {
    amount = normalizePiAmount(payment.amount);
  } catch {
    return "Payment amount does not match the awarded bid.";
  }
  if (typeof payment.memo !== "string" || !payment.memo.startsWith(MEMO_PREFIX)) {
    return "Payment memo does not match this settlement.";
  }
  const expected = signIntent(intentId, amount, payment.memo, taskId, uid);
  if (!timingSafeHexEqual(expected, proof)) {
    return "Payment does not match this settlement.";
  }
  return null;
}

export async function piRequest(path, options = {}) {
  const key = apiKey();
  if (!key) throw new Error("PI_NETWORK_API_KEY is not configured on the server.");
  const response = await fetch(`https://api.minepi.com/v2${path}`, {
    method: options.method || "GET",
    headers: {
      Authorization: `Key ${key}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
    },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok) {
    const message = data?.message || data?.error || `Pi request failed (${response.status}).`;
    throw new Error(publicError(new Error(String(message))));
  }
  return data;
}

export async function piUserMe(accessToken) {
  const token = cleanId(accessToken, "Access token");
  const response = await fetch("https://api.minepi.com/v2/me", {
    headers: { Authorization: `Bearer ${token}` },
  });
  const text = await response.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!response.ok || !data?.uid || !data?.username) {
    const message = data?.message || data?.error || "Could not verify Pi access token.";
    throw new Error(String(message).split(token).join("[redacted]"));
  }
  return { uid: String(data.uid), username: String(data.username) };
}

export function publicError(error) {
  const key = apiKey();
  const message = error instanceof Error ? error.message : "Payment request failed.";
  return key ? message.split(key).join("[redacted]") : message;
}

export function cleanId(value, label) {
  const clean = String(value || "").trim();
  if (!clean || clean.length > 200) throw new Error(`${label} is required.`);
  return clean;
}
