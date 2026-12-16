import fs from "node:fs";

const DEFAULT_STORE_PATH = "/tmp/robomesh-store.json";
const memoryStore = new Map();

function kvConfig() {
  const url = (process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || "").trim();
  const token = (process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || "").trim();
  if (!url || !token) return null;
  return { url: url.replace(/\/+$/, ""), token };
}

export function isKvConfigured() {
  return Boolean(kvConfig());
}

function storePath() {
  return process.env.ROBOMESH_STORE_PATH || DEFAULT_STORE_PATH;
}

function readDiskStore() {
  try {
    const raw = fs.readFileSync(storePath(), "utf8");
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function writeDiskStore(data) {
  try {
    fs.writeFileSync(storePath(), JSON.stringify(data), "utf8");
  } catch {
    // Non-fatal in read-only runtimes; memoryStore still holds warm-instance state.
  }
}

async function kvGet(key) {
  const cfg = kvConfig();
  if (!cfg) return null;
  const res = await fetch(`${cfg.url}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${cfg.token}` },
  });
  if (!res.ok) return null;
  const data = await res.json();
  if (data?.result == null) return null;
  try {
    return typeof data.result === "string" ? JSON.parse(data.result) : data.result;
  } catch {
    return data.result;
  }
}

async function kvSet(key, value) {
  const cfg = kvConfig();
  if (!cfg) return false;
  const res = await fetch(`${cfg.url}/set/${encodeURIComponent(key)}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(JSON.stringify(value)),
  });
  return res.ok;
}

export async function getRecord(namespace, id) {
  const key = `robomesh:${namespace}:${id}`;
  if (isKvConfigured()) {
    const remote = await kvGet(key);
    if (remote != null) return remote;
  }
  if (memoryStore.has(key)) return memoryStore.get(key);
  const disk = readDiskStore();
  if (Object.prototype.hasOwnProperty.call(disk, key)) {
    memoryStore.set(key, disk[key]);
    return disk[key];
  }
  return null;
}

export async function setRecord(namespace, id, value) {
  const key = `robomesh:${namespace}:${id}`;
  memoryStore.set(key, value);
  if (isKvConfigured()) {
    await kvSet(key, value);
    return;
  }
  const disk = readDiskStore();
  disk[key] = value;
  writeDiskStore(disk);
}

export function getIntent(intentId) {
  return getRecord("intent", intentId);
}

export function saveIntent(intentId, record) {
  return setRecord("intent", intentId, record);
}

export function getPaymentIntentId(paymentId) {
  return getRecord("payment", paymentId);
}

export function bindPaymentId(paymentId, intentId) {
  return setRecord("payment", paymentId, intentId);
}

export function getTxidIntentId(txid) {
  return getRecord("txid", txid);
}

export function bindTxid(txid, intentId) {
  return setRecord("txid", txid, intentId);
}
