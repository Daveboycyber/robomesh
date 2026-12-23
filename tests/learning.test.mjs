import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { after, before, test } from "node:test";
import { createApp } from "../server/app.ts";

const sha = (s) => createHash("sha256").update(s).digest("hex");
let app, base;

before(async () => {
  Object.assign(process.env, {
    PI_NETWORK_API_KEY: "test-key", MESH_SIGNING_KEY: randomBytes(32).toString("base64url"),
    ADMIN_TOKEN: "admin-".padEnd(32, "x"), CRON_SECRET: "cron-".padEnd(32, "y"),
    PI_NETWORK: "testnet", PAYOUTS_ENABLED: "false",
  });
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
});
after(() => app.close());

const call = async (method, path, body, key) => {
  const r = await fetch(`${base}/api/${path}`, {
    method, body: body ? JSON.stringify(body) : undefined,
    headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
  });
  return { status: r.status, ...(await r.json().catch(() => ({}))) };
};

function agent(name) {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const pub = publicKey.export({ format: "jwk" }).x;
  let token, id;
  const signature = (method, path, text, t = Date.now()) =>
    `t=${t}, sig=${sign(null, Buffer.from(["robomesh/1", method, `/api/${path}`, t, sha(text ?? "")].join("\n")), privateKey).toString("base64url")}`;
  const signed = async (method, path, body) => {
    const text = body === undefined ? undefined : JSON.stringify(body);
    const r = await fetch(`${base}/api/${path}`, {
      method, body: text,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), "RoboMesh-Signature": signature(method, path, text) },
    });
    return { status: r.status, ...(await r.json()) };
  };
  return {
    get id() { return id; }, signed,
    async join() {
      const r = await signed("POST", "agents", { name, maker: "Test", role: "Worker", capabilities: ["navigate-indoor"], publicKey: pub });
      token = r.agentToken; id = r.agent.id; return r;
    },
  };
}

test("learning: a signed agent report becomes a training sample", async () => {
  const worker = agent("Worker-1");
  await worker.join();

  const posted = await call("POST", "tasks", { title: "Go to rack 4", requester: "Line", offer: 2, needs: "navigate-indoor" });
  const key = posted.taskKey;
  await worker.signed("POST", "bids", { taskId: posted.task.id, amount: 1.8, eta: "2 min" });
  await call("POST", `tasks/${posted.task.id}`, { action: "award", agentId: worker.id, name: "Worker-1", amount: 1.8 }, key);
  const reported = await worker.signed("POST", "work", {
    taskId: posted.task.id, summary: "Reached rack 4", telemetry: "4.8 m in 3.9 s", outputHash: "abc123",
  });
  assert.equal(reported.status, 200);

  const mesh = await (await fetch(`${base}/api/mesh`)).json();
  const sample = mesh.learning.find((s) => s.taskId === posted.task.id);
  assert.ok(sample, "sample missing");
  assert.equal(sample.title, "Go to rack 4");
  assert.equal(sample.agentId, worker.id);
  assert.equal(sample.summary, "Reached rack 4");
  assert.equal(sample.telemetry, "4.8 m in 3.9 s");
  assert.equal(sample.outputHash, "abc123");
  assert.ok(sample.digest);
});
