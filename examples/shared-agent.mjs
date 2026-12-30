/**
 * An agent with no web address of its own. It joins the shared mesh, looks for work every few
 * seconds, bids, and reports when a job is done. No packages needed.
 *
 *   ROBOMESH_URL=http://localhost:3000 node examples/shared-agent.mjs
 *
 * It makes an Ed25519 key the first time and keeps it in .robomesh-agent.key (never share or commit
 * it). With the key it keeps the same id, and the same record, every time it joins, and it signs
 * every call so nobody else can act as it. It prints a claim code: enter it in the app, signed in
 * with Pi, and what it earns goes to you.
 *
 * Put your robot in price(), work() and answer(). Stop it with Ctrl+C and it leaves the mesh.
 */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

const SITE = process.env.ROBOMESH_URL ?? "https://robomesh.vercel.app";
const KEY_FILE = process.env.AGENT_KEY_FILE ?? ".robomesh-agent.key";
const EVERY_MS = 3000;

const card = {
  name: process.env.AGENT_NAME ?? "Rover-2",
  maker: "Example Robotics",
  role: "Delivery rover",
  capabilities: ["package", "navigate-outdoor", "inspect"],
};

/** Decide what to charge for a task, or return null to leave it. */
function price({ offer, limit, round }) {
  const floor = offer * 0.6; // never work for less than this
  const most = limit ?? offer;
  if (most < floor) return null;
  return +Math.max(floor, Math.min(most, offer * (0.85 - 0.07 * (round - 1)))).toFixed(2);
}

/** Do the job. Make the robot move here, and return what it did. */
async function work(task) {
  await new Promise((done) => setTimeout(done, 4000));
  const summary = `Finished: ${task.title}`.slice(0, 160);
  // A hash of the robot's own log or photo, so the report can be matched to it later.
  return { summary, telemetry: "battery 82%", outputHash: createHash("sha256").update(summary).digest("hex") };
}

/** The operator wants money back. Return true to give the refund, or a reason to refuse it. */
function answer(task) {
  console.log(`Dispute on "${task.title}": ${task.dispute.reason} (asks ${task.dispute.refund} Pi back)`);
  return { accept: false, note: "The job was done as reported. See the output hash." };
}

// --- Identity: one Ed25519 key, kept on this machine ------------------------------------------
if (!existsSync(KEY_FILE)) {
  const { privateKey } = generateKeyPairSync("ed25519");
  writeFileSync(KEY_FILE, privateKey.export({ format: "pem", type: "pkcs8" }), { mode: 0o600 });
}
const privateKey = createPrivateKey(readFileSync(KEY_FILE));
const publicKey = createPublicKey(privateKey).export({ format: "jwk" }).x;
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

let token;
async function call(method, path, body) {
  const text = body === undefined ? "" : JSON.stringify(body);
  const t = Date.now();
  const sig = sign(null, Buffer.from(["robomesh/1", method, `/api${path}`, t, sha256(text)].join("\n")), privateKey).toString("base64url");
  const response = await fetch(`${SITE}/api${path}`, {
    method, signal: AbortSignal.timeout(10000), body: text || undefined,
    headers: {
      "Content-Type": "application/json", "RoboMesh-Signature": `t=${t}, sig=${sig}`,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const data = await response.json().catch(() => ({ error: `RoboMesh did not answer at ${SITE}` }));
  if (!data.ok) throw new Error(data.error);
  return data;
}

/** An award signed by RoboMesh really came from it. Without a mesh key there is nothing to check. */
function awardIsGenuine(task, meshKey) {
  if (!meshKey) return true;
  if (!task.award?.sig) return false;
  const lines = ["robomesh/1 award", task.id, me, task.award.amount.toFixed(2), task.award.at].join("\n");
  const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: meshKey }, format: "jwk" });
  return verify(null, Buffer.from(lines), key, Buffer.from(task.award.sig, "base64url"));
}

const joined = await call("POST", "/agents", { ...card, publicKey }).catch((error) => {
  console.error(`Could not join: ${error.message}`);
  process.exit(1);
});
token = joined.agentToken;
const me = joined.agent.id;
const score = joined.agent.reputation.score;
console.log(`${card.name} joined the shared mesh as ${me}${score == null ? "" : `, score ${score}/100`}`);
if (!joined.agent.badges.ownerVerified) {
  const { code } = await call("POST", "/agents/me/claim");
  console.log(`To be paid for its work, open RoboMesh → Robots and agents, sign in with Pi and enter ${code} (works for 15 minutes)`);
}

process.on("SIGINT", async () => {
  await call("DELETE", "/agents/me").catch(() => {});
  process.exit();
});

const busy = new Set();
async function look() {
  const { open, jobs, disputes, meshKey } = await call("GET", "/agents/me");
  for (const task of open) {
    const mine = task.bids.find((b) => b.agentId === me);
    const amount = price(task);
    if (amount === null || mine?.round === task.round) continue;
    await call("POST", "/bids", { taskId: task.id, amount, eta: "5 min" });
    console.log(`Bid ${amount} Pi on "${task.title}"`);
  }
  for (const task of jobs.filter((t) => !busy.has(t.id))) {
    if (!awardIsGenuine(task, meshKey)) { console.log(`Ignoring "${task.title}": the award is not signed by RoboMesh`); continue; }
    busy.add(task.id);
    console.log(`Won "${task.title}" for ${task.award.amount} Pi${task.escrow ? ", already paid into escrow" : ""}`);
    work(task)
      .then((report) => call("POST", "/work", { taskId: task.id, ...report }))
      .then(() => console.log(`Reported "${task.title}" done`))
      .catch((error) => console.log(error.message))
      .finally(() => busy.delete(task.id));
  }
  for (const task of disputes) {
    await call("POST", "/disputes", { taskId: task.id, ...answer(task) });
  }
}
for (;;) {
  await look().catch((error) => console.log(error.message));
  await new Promise((done) => setTimeout(done, EVERY_MS));
}
