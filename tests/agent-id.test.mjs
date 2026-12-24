import assert from "node:assert/strict";
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { after, before, test } from "node:test";
import { createApp } from "../server/app.ts";
import { newProfile } from "../server/mesh/reputation.ts";
import { Store } from "../server/store/store.ts";

const sha = (s) => createHash("sha256").update(s).digest("hex");
const hash = (pub) => sha(`robomesh-agent:${pub}`);
let app, base, store;

before(async () => {
  Object.assign(process.env, { PI_NETWORK_API_KEY: "test-key", MESH_SIGNING_KEY: randomBytes(32).toString("base64url") });
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
  store = app.get(Store);
});
after(() => app.close());

function newKey() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return { pub: publicKey.export({ format: "jwk" }).x, privateKey };
}
async function join({ pub, privateKey }) {
  const body = JSON.stringify({ name: "Arm-1", maker: "Open Lab", role: "Picker", capabilities: ["pick"], publicKey: pub });
  const t = Date.now();
  const sig = sign(null, Buffer.from(["robomesh/1", "POST", "/api/agents", t, sha(body)].join("\n")), privateKey).toString("base64url");
  const response = await fetch(`${base}/api/agents`, {
    method: "POST", body, headers: { "Content-Type": "application/json", "RoboMesh-Signature": `t=${t}, sig=${sig}` },
  });
  return { status: response.status, ...(await response.json()) };
}
/** A robot that already has a record and an owner. */
const known = (id, publicKey) => {
  const profile = { ...newProfile(id, publicKey), owner: { uid: "u1", username: "ada" } };
  return { ...profile, stats: { ...profile.stats, awarded: 4, completed: 4, settled: 4, earned: 3 } };
};

test("a new agent gets a long id made from its key, and keeps it", async () => {
  const key = newKey();
  const first = await join(key);
  assert.equal(first.agent.id, `ag_${hash(key.pub).slice(0, 32)}`);
  assert.equal((await join(key)).agent.id, first.agent.id);
  assert.match(first.agentToken, /^ag_[a-f0-9]{32}\./);
});

test("an agent from before keeps its short id, its record and its owner", async () => {
  const key = newKey(), id = `ag_${hash(key.pub).slice(0, 12)}`;
  await store.write(`profile:${id}`, JSON.stringify(known(id, key.pub)), 60);
  const back = await join(key);
  assert.equal(back.agent.id, id);
  assert.equal(back.agent.reputation.jobs, 4);
  assert.equal((await store.get(`profile:${id}`)).owner.username, "ada");
});

test("a key that matches another agent's short id does not get its record", async () => {
  const mine = newKey(), theirs = newKey(), id = `ag_${hash(mine.pub).slice(0, 12)}`;
  const before = known(id, theirs.pub);
  await store.write(`profile:${id}`, JSON.stringify(before), 60);
  const joined = await join(mine);
  assert.notEqual(joined.agent.id, id);
  assert.equal(joined.agent.reputation.score, null, "it starts with no record");
  assert.deepEqual(await store.get(`profile:${id}`), before, "the other agent is untouched");
});

test("an id that belongs to another key is refused, and nothing is changed", async () => {
  const mine = newKey(), theirs = newKey(), id = `ag_${hash(mine.pub).slice(0, 32)}`;
  const before = known(id, theirs.pub);
  await store.write(`profile:${id}`, JSON.stringify(before), 60);
  const refused = await join(mine);
  assert.equal(refused.status, 403);
  assert.equal(refused.agentToken, undefined);
  assert.deepEqual(await store.get(`profile:${id}`), before);
  assert.equal(await store.get(`agent:${id}`), null, "it is not listed either");
});
