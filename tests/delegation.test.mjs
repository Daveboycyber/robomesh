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

test("delegation: limits, finishing rule, and self-award", async () => {
  const parent = agent("Parent");
  const child = agent("Child");
  await parent.join();
  await child.join();

  // Operator posts a parent task and awards it to Parent.
  const posted = await call("POST", "tasks", { title: "Deliver crate", requester: "Line", offer: 2, needs: "navigate-indoor" });
  assert.equal(posted.status, 201);
  const parentId = posted.task.id;
  const key = posted.taskKey;
  await parent.signed("POST", "bids", { taskId: parentId, amount: 2, eta: "5 min" });
  const awarded = await call("POST", `tasks/${parentId}`, { action: "award", agentId: parent.id, name: "Parent", amount: 2 }, key);
  assert.equal(awarded.status, 200);
  assert.equal(awarded.task.status, "working");

  // Parent posts a subtask within the limit.
  const sub = await parent.signed("POST", "subtasks", { parentId, title: "Check the dock", offer: 0.5, needs: "navigate-indoor" });
  assert.equal(sub.status, 200, JSON.stringify(sub));
  assert.equal(sub.task.parentId, parentId);
  assert.equal(sub.task.delegatedBy, parent.id);
  const subKey = sub.taskKey;

  // Offer that would exceed the parent is refused.
  const over = await parent.signed("POST", "subtasks", { parentId, title: "Too much", offer: 1.6 });
  assert.equal(over.status, 409);

  // Parent cannot award the subtask to itself.
  await parent.signed("POST", "bids", { taskId: sub.task.id, amount: 0.5, eta: "1 min" });
  const self = await call("POST", `tasks/${sub.task.id}`, { action: "award", agentId: parent.id, name: "Parent", amount: 0.5 }, subKey);
  assert.equal(self.status, 409);

  // Child bids and is awarded.
  await child.signed("POST", "bids", { taskId: sub.task.id, amount: 0.4, eta: "1 min" });
  const childAward = await call("POST", `tasks/${sub.task.id}`, { action: "award", agentId: child.id, name: "Child", amount: 0.4 }, subKey);
  assert.equal(childAward.status, 200);

  // Parent cannot report done while the subtask is still working.
  const blocked = await parent.signed("POST", "work", { taskId: parentId, summary: "Done" });
  assert.equal(blocked.status, 409);

  // Child finishes the subtask. Parent can then report.
  await child.signed("POST", "work", { taskId: sub.task.id, summary: "Dock clear" });
  const done = await parent.signed("POST", "work", { taskId: parentId, summary: "Crate delivered" });
  assert.equal(done.status, 200);
  assert.equal(done.task.status, "verified");

  // Nested delegation is refused.
  const nested = await child.signed("POST", "subtasks", { parentId: sub.task.id, title: "Nested", offer: 0.1 });
  assert.equal(nested.status, 409);
});
