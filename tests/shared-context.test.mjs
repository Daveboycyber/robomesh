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

function agent(name) {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const pub = publicKey.export({ format: "jwk" }).x;
  let token;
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
    signed,
    async join() {
      const r = await signed("POST", "agents", { name, maker: "Test", role: "Scout", capabilities: ["navigate-indoor"], publicKey: pub });
      token = r.agentToken; return r;
    },
  };
}

test("shared context: places and observations are published and listed", async () => {
  const scout = agent("Scout-1");
  await scout.join();

  const place = await scout.signed("POST", "places", { name: "rack 4", x: 9, y: 9 });
  assert.equal(place.status, 200, JSON.stringify(place));
  assert.equal(place.place.name, "rack 4");
  assert.equal(place.place.x, 9);

  // Republishing the same name updates it.
  const updated = await scout.signed("POST", "places", { name: "rack 4", x: 8.5, y: 9.2, theta: 1.57 });
  assert.equal(updated.place.id, place.place.id);
  assert.equal(updated.place.x, 8.5);

  const note = await scout.signed("POST", "observations", { text: "Path clear to rack 4", placeId: place.place.id });
  assert.equal(note.status, 200);
  assert.equal(note.observation.placeId, place.place.id);

  // An observation about a missing place is refused.
  const missing = await scout.signed("POST", "observations", { text: "Nowhere", placeId: "pl_doesnotexist" });
  assert.equal(missing.status, 404);

  const mesh = await (await fetch(`${base}/api/mesh`)).json();
  assert.ok(mesh.places.some((p) => p.name === "rack 4"));
  assert.ok(mesh.observations.some((o) => o.text === "Path clear to rack 4"));
});
