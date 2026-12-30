import assert from "node:assert/strict";
import { createHash, createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from "node:crypto";
import { after, before, test } from "node:test";
import { Keypair, Transaction } from "@stellar/stellar-base";
import { createApp } from "../server/app.ts";
import { bidValue } from "../server/mesh/reputation.ts";

// The real NestJS app over real HTTP. Pi, the Pi blockchain and the database are faked.
const realFetch = globalThis.fetch;
const sha = (s) => createHash("sha256").update(s).digest("hex");
const wallet = Keypair.random();
const ADMIN = "admin-".padEnd(32, "x"), CRON = "cron-".padEnd(32, "y");
let app, base;

before(async () => {
  Object.assign(process.env, {
    PI_NETWORK_API_KEY: "test-key", PAYMENTS_LIVE: "true", MESH_SIGNING_KEY: randomBytes(32).toString("base64url"),
    ADMIN_TOKEN: ADMIN, CRON_SECRET: CRON, PI_NETWORK: "testnet", PI_WALLET_SEED: wallet.secret(), PAYOUTS_ENABLED: "false",
  });
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
});
after(() => app.close());

/** Pi: users, user-to-app payments the operator makes, and app-to-user payouts. The chain: sent transactions. */
const pi = { payments: new Map(), users: { op: "u-op", owner: "u-owner", stranger: "u-x" }, made: 0 };
const chain = { txs: new Map(), refuse: false, lose: false };
globalThis.fetch = async (url, { method = "GET", headers = {}, body } = {}) => {
  url = String(url);
  if (url.startsWith("https://api.testnet.minepi.com")) {
    const path = url.slice("https://api.testnet.minepi.com".length);
    if (path === `/accounts/${wallet.publicKey()}`) return Response.json({ sequence: "100" });
    if (path === "/fee_stats") return Response.json({ last_ledger_base_fee: "100000" });
    if (path === "/transactions" && method === "POST") {
      if (chain.refuse) return Response.json({ extras: { result_codes: { transaction: "tx_insufficient_balance" } } }, { status: 400 });
      const tx = new Transaction(new URLSearchParams(String(body)).get("tx"), "Pi Testnet");
      chain.txs.set(tx.hash().toString("hex"), tx);
      if (chain.lose) throw new Error("connection reset");
      return Response.json({ hash: tx.hash().toString("hex") });
    }
    const hash = path.match(/^\/transactions\/([a-f0-9]{64})$/)?.[1];
    if (hash) return chain.txs.has(hash) ? Response.json({ successful: true }) : new Response("{}", { status: 404 });
    return new Response("{}", { status: 404 });
  }
  assert.ok(url.startsWith("https://api.minepi.com/v2/"), url);
  const path = url.slice("https://api.minepi.com/v2".length);
  if (path === "/me") {
    const who = headers.Authorization?.slice(7);
    return pi.users[who] ? Response.json({ uid: pi.users[who], username: who }) : new Response("no", { status: 401 });
  }
  if (path === "/payments" && method === "POST") {
    const { payment } = JSON.parse(body);
    const id = `a2u_${++pi.made}`;
    pi.payments.set(id, { identifier: id, ...payment, direction: "app_to_user", to_address: Keypair.random().publicKey(), status: {}, transaction: null });
    return Response.json(pi.payments.get(id));
  }
  if (path === "/payments/incomplete_server_payments") {
    return Response.json({ incomplete_server_payments: [...pi.payments.values()].filter((p) => p.direction === "app_to_user" && !p.status.developer_completed) });
  }
  const [id, action] = path.split("/payments/")[1].split("/");
  const p = pi.payments.get(id);
  if (method === "POST") {
    if (action === "complete") { p.status.developer_completed = true; p.transaction = { txid: JSON.parse(body ?? "{}").txid }; }
    else p.status[{ approve: "developer_approved", cancel: "cancelled" }[action]] = true;
  }
  return Response.json(p);
};

async function call(method, path, body, auth, extra = {}) {
  const text = body === undefined ? undefined : JSON.stringify(body);
  const response = await realFetch(`${base}/api/${path}`, {
    method, body: text,
    headers: { "Content-Type": "application/json", ...(auth ? { Authorization: `Bearer ${auth}` } : {}), ...extra },
  });
  return { status: response.status, ...(await response.json()) };
}

/** An agent with its own Ed25519 key, signing each call the way the README says. */
function keyAgent() {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const pub = publicKey.export({ format: "jwk" }).x;
  let token;
  const signature = (method, path, text, t = Date.now()) =>
    `t=${t}, sig=${sign(null, Buffer.from(["robomesh/1", method, `/api/${path}`, t, sha(text ?? "")].join("\n")), privateKey).toString("base64url")}`;
  const signed = async (method, path, body, opts = {}) => {
    const text = body === undefined ? undefined : JSON.stringify(body);
    const header = opts.header ?? signature(method, path, text);
    const response = await realFetch(`${base}/api/${path}`, {
      method, body: text,
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}), "RoboMesh-Signature": header },
    });
    return { status: response.status, header, ...(await response.json()) };
  };
  const card = { name: "Arm-1", maker: "Open Lab", role: "Picker", capabilities: ["pick"], publicKey: pub };
  return {
    pub, signed, signature,
    get token() { return token; },
    async join() { const r = await signed("POST", "agents", card); token = r.agentToken; return r; },
  };
}

const operator = async (over) => {
  const { task, taskKey } = await call("POST", "tasks", { title: "Pick bin 3", requester: "Line 2", offer: 2, needs: "pick", ...over });
  return { task, key: taskKey, act: (body) => call("POST", `tasks/${task.id}`, body, taskKey),
    lock: () => call("POST", "settlement", { title: task.title, awardedAgent: "Arm-1", amount: 2, task: { id: task.id, key: taskKey } }, "op") };
};

/** Award to the agent, have it report, and pay into escrow as the operator. */
async function paidJob(agent, amount = 2) {
  const job = await operator();
  await agent.signed("POST", "bids", { taskId: job.task.id, amount, eta: "2 min" });
  await job.act({ action: "award", agentId: agent.id, name: "Arm-1", amount });
  await agent.signed("POST", "work", { taskId: job.task.id, summary: "Picked 12 items", outputHash: "abc123" });
  const lock = await call("POST", "settlement", { title: job.task.title, awardedAgent: "Arm-1", amount, task: { id: job.task.id, key: job.key } }, "op");
  const id = `pay_${job.task.id}`;
  pi.payments.set(id, {
    amount: lock.amount, memo: lock.memo, user_uid: "u-op", direction: "user_to_app", status: {},
    metadata: { intentId: lock.intentId, issuedAt: lock.issuedAt, proof: lock.proof, taskId: lock.taskId },
  });
  await call("POST", "approve", { paymentId: id });
  await call("POST", "complete", { paymentId: id, txid: `tx_${job.task.id}` });
  return job;
}
const onMesh = async (id) => (await call("GET", "mesh")).tasks.find((t) => t.id === id);
const payouts = async () => (await call("GET", "admin/payouts", undefined, ADMIN)).payouts;

let arm;
test("an agent with a key keeps its id, and only the key holder can act as it", async () => {
  arm = keyAgent();
  const first = await arm.join();
  assert.equal(first.status, 201);
  arm.id = first.agent.id;
  assert.equal(first.agent.badges.signed, true);
  assert.equal(first.agent.reputation.score, null, "no record yet");

  // A copied join, sent again, is refused: it would hand out a new token.
  const replay = await realFetch(`${base}/api/agents`, {
    method: "POST", headers: { "Content-Type": "application/json", "RoboMesh-Signature": first.header },
    body: JSON.stringify({ name: "Arm-1", maker: "Open Lab", role: "Picker", capabilities: ["pick"], publicKey: arm.pub }),
  });
  assert.equal(replay.status, 401);

  const again = await arm.join();
  assert.equal(again.agent.id, arm.id, "the same key gives the same id");

  // The token alone is not enough.
  assert.equal((await call("GET", "agents/me", undefined, arm.token)).code, "signin");
  const old = arm.signature("GET", "agents/me", undefined, Date.now() - 120_000);
  assert.equal((await arm.signed("GET", "agents/me", undefined, { header: old })).code, "signin", "a stale signature is refused");
  assert.equal((await arm.signed("GET", "agents/me")).ok, true);

  // Nobody can join with someone else's key.
  const thief = keyAgent();
  const forged = await call("POST", "agents", { name: "Arm-1", maker: "x", role: "x", capabilities: ["pick"], publicKey: arm.pub },
    undefined, { "RoboMesh-Signature": thief.signature("POST", "agents", "{}") });
  assert.equal(forged.code, "signin");
});

test("awards are signed by the mesh, and reports keep the agent's signature", async () => {
  const { meshKey } = await call("GET", "identity");
  assert.match(meshKey, /^[A-Za-z0-9_-]{43}$/);
  const job = await operator();
  await arm.signed("POST", "bids", { taskId: job.task.id, amount: 1.5, eta: "2 min" });
  const { task } = await job.act({ action: "award", agentId: arm.id, name: "Arm-1", amount: 1.5 });
  const message = ["robomesh/1 award", task.id, arm.id, "1.50", task.award.at].join("\n");
  const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: meshKey }, format: "jwk" });
  assert.ok(verify(null, Buffer.from(message), key, Buffer.from(task.award.sig, "base64url")));

  const report = await arm.signed("POST", "work", { taskId: task.id, summary: "Done", outputHash: "f00d" });
  const { signed } = report.task.proof;
  assert.equal(signed.publicKey, arm.pub);
  assert.deepEqual(JSON.parse(signed.body), { taskId: task.id, summary: "Done", outputHash: "f00d" }, "anyone can check the exact report");
});

test("paid money is held, released with the fee taken, and owed to the owner", async () => {
  const job = await paidJob(arm);
  const held = await onMesh(job.task.id);
  assert.equal(held.status, "verified");
  assert.equal(held.escrow.amount, 2);
  assert.equal((await job.act({ action: "reopen" })).code, "conflict", "held money cannot be walked away from");

  const { task } = await job.act({ action: "release" });
  assert.equal(task.status, "settled");
  assert.deepEqual(task.split, { fee: 0.06, owner: 1.94, refund: 0, feeBps: 300, physical: 1.552, compute: 0.388 });
  const mesh = await call("GET", "mesh");
  const entry = mesh.ledger.find((l) => l.taskId === task.id);
  assert.equal(entry.id, `le_${task.id}`);
  assert.equal(entry.pi, 2);
  assert.deepEqual(entry.splits.map((s) => [s.role, s.pi]), [["physical", 1.552], ["compute", 0.388], ["fee", 0.06]]);
  const again = await call("GET", "mesh");
  assert.equal(again.ledger.filter((l) => l.taskId === task.id).length, 1, "closing twice does not duplicate the ledger");

  const owed = (await payouts()).find((p) => p.taskId === task.id);
  assert.equal(owed.kind, "owner");
  assert.equal(owed.amount, 1.94);
  assert.equal(owed.state, "queued");
  assert.equal(owed.uid, undefined);
});

test("a dispute the agent accepts refunds the operator and pays the agent the rest", async () => {
  const job = await paidJob(arm);
  assert.equal((await job.act({ action: "dispute", reason: "Two items missing", refund: 5 })).ok, false, "not more than was paid");
  const { task } = await job.act({ action: "dispute", reason: "Two items missing", refund: 0.5 });
  assert.equal(task.status, "disputed");
  assert.equal((await job.act({ action: "dispute", reason: "again", refund: 0.5 })).code, "conflict");

  const { disputes } = await arm.signed("GET", "agents/me");
  assert.ok(disputes.some((t) => t.id === task.id));
  const answered = await arm.signed("POST", "disputes", { taskId: task.id, accept: true, note: "Fair, bin was short" });
  assert.equal(answered.task.status, "settled");
  assert.equal(answered.task.resolution.by, "agent");
  assert.deepEqual(answered.task.split, { fee: 0.045, owner: 1.455, refund: 0.5, feeBps: 300, physical: 1.164, compute: 0.291 });
  const mine = (await payouts()).filter((p) => p.taskId === task.id).map((p) => [p.kind, p.amount]).sort();
  assert.deepEqual(mine, [["owner", 1.455], ["refund", 0.5]]);
});

test("a refused dispute waits for an admin, who can refund all of it", async () => {
  const job = await paidJob(arm);
  await job.act({ action: "dispute", reason: "Wrong bin", refund: 2 });
  const refused = await arm.signed("POST", "disputes", { taskId: job.task.id, accept: false, note: "Bin 3 was picked, see hash" });
  assert.equal(refused.task.status, "disputed");
  assert.equal(refused.task.dispute.answer.text, "Bin 3 was picked, see hash");
  assert.equal((await call("POST", `admin/tasks/${job.task.id}/resolve`, { refund: 2 }, "wrong".padEnd(32))).code, "forbidden");
  const { task } = await call("POST", `admin/tasks/${job.task.id}/resolve`, { refund: 2 }, ADMIN);
  assert.equal(task.status, "refunded");
  assert.equal(task.resolution.by, "admin");
  assert.deepEqual((await payouts()).filter((p) => p.taskId === task.id).map((p) => p.kind), ["refund"]);
});

test("with no dispute in time the money is released on its own", async () => {
  process.env.ESCROW_WINDOW_SECONDS = "0.2";
  try {
    const job = await paidJob(arm);
    await new Promise((done) => setTimeout(done, 300));
    const task = await onMesh(job.task.id);
    assert.equal(task.status, "settled");
    assert.equal(task.resolution.by, "timeout");
    assert.equal((await job.act({ action: "dispute", reason: "late", refund: 1 })).code, "conflict");
  } finally {
    delete process.env.ESCROW_WINDOW_SECONDS;
  }
});

test("the record counts jobs, disputes and earnings, and ranks bids by it", async () => {
  const me = (await call("GET", "mesh")).agents.find((a) => a.id === arm.id);
  const r = me.reputation;
  assert.equal(r.jobs, 3, "three paid out to the owner; the full refund is not one");
  assert.equal(r.completion, 1);
  assert.equal(r.disputeRate, 0.4);
  assert.ok(r.score > 0 && r.score < 100);
  assert.equal(r.earned, 5.335);

  const fresh = keyAgent();
  const joined = await fresh.join();
  fresh.id = joined.agent.id;
  const job = await operator();
  await arm.signed("POST", "bids", { taskId: job.task.id, amount: 1.0, eta: "1 min" });
  await fresh.signed("POST", "bids", { taskId: job.task.id, amount: 0.99, eta: "1 min" });
  const ranked = (await onMesh(job.task.id)).bids;
  // Two of this agent's five jobs ended in refunds, so its record is barely above a new agent's.
  assert.deepEqual(ranked.map((b) => b.agentId), [fresh.id, arm.id]);
  assert.ok(ranked[0].value < ranked[1].value);
  assert.ok(bidValue(1, 90) < bidValue(0.8, 40), "a strong record beats a lower price from a weak one");
  assert.ok(bidValue(0.8, null) < bidValue(1, 70), "but not a much lower price from a new agent");
});

test("an owner claims an agent with its code, then payouts are sent once each", async () => {
  // Nothing moves while payouts are off.
  assert.equal((await call("POST", "admin/payouts/run", undefined, ADMIN)).enabled, false);

  const { code } = await arm.signed("POST", "agents/me/claim");
  assert.match(code, /^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
  assert.equal((await call("POST", "owners/claim", { code: "AAAA-BBBB" }, "owner")).code, "forbidden");
  assert.equal((await call("POST", "owners/claim", { code }, "owner")).agentId, arm.id);
  assert.equal((await call("POST", "owners/claim", { code }, "stranger")).code, "forbidden", "a code works once");
  assert.equal((await call("GET", "mesh")).agents.find((a) => a.id === arm.id).badges.ownerVerified, true);

  process.env.PAYOUTS_ENABLED = "true";
  try {
    const cron = await realFetch(`${base}/api/cron`, { headers: { Authorization: `Bearer ${CRON}` } }).then((r) => r.json());
    assert.equal(cron.failed, 0);
    assert.ok(cron.sent >= 5, `sent ${cron.sent}`);
    const all = await payouts();
    assert.ok(all.every((p) => p.state === "sent" && p.txid === p.txHash), JSON.stringify(all.map((p) => p.state)));
    const sentTxs = chain.txs.size;
    assert.equal(sentTxs, all.length, "one transaction per payout");
    const [one] = [...chain.txs.values()];
    assert.equal(one.source, wallet.publicKey());
    assert.ok(pi.payments.has(one.memo.value.toString()), "the memo is the Pi payment id");

    // Running again sends nothing more.
    await call("POST", "admin/payouts/run", undefined, ADMIN);
    assert.equal(chain.txs.size, sentTxs);

    const owned = await call("GET", "owners/me", undefined, "owner");
    assert.deepEqual(owned.agents.map((a) => a.id), [arm.id]);
    assert.ok(owned.payouts.length >= 3 && owned.payouts.every((p) => p.kind === "owner"));
  } finally {
    process.env.PAYOUTS_ENABLED = "false";
  }
});

test("a payout whose reply was lost is finished, not sent twice", async () => {
  const job = await paidJob(arm);
  await job.act({ action: "release" });
  process.env.PAYOUTS_ENABLED = "true";
  try {
    chain.lose = true;
    const before = chain.txs.size;
    assert.equal((await call("POST", "admin/payouts/run", undefined, ADMIN)).sent, 0);
    chain.lose = false;
    assert.equal((await call("POST", "admin/payouts/run", undefined, ADMIN)).sent, 1);
    assert.equal(chain.txs.size, before + 1, "the saved transaction was found on the chain, not built again");

    const other = await paidJob(arm);
    await other.act({ action: "release" });
    chain.refuse = true;
    assert.equal((await call("POST", "admin/payouts/run", undefined, ADMIN)).failed, 1);
    chain.refuse = false;
    const failed = (await payouts()).find((p) => p.taskId === other.task.id);
    assert.equal(failed.state, "failed");
    assert.match(failed.note, /tx_insufficient_balance/);
    assert.equal((await call("POST", `admin/payouts/${failed.id}/retry`, undefined, ADMIN)).payout.state, "queued");
    assert.equal((await call("POST", "admin/payouts/run", undefined, ADMIN)).sent, 1);
  } finally {
    process.env.PAYOUTS_ENABLED = "false";
  }
});

test("an agent that cannot do the job gives it back, and a held payment goes back to the operator", async () => {
  const job = await operator();
  await arm.signed("POST", "bids", { taskId: job.task.id, amount: 1, eta: "1 min" });
  await job.act({ action: "award", agentId: arm.id, name: "Arm-1", amount: 1 });
  const other = keyAgent();
  await other.join();
  assert.equal((await other.signed("POST", "failures", { taskId: job.task.id, reason: "not mine" })).code, "forbidden");
  const back = await arm.signed("POST", "failures", { taskId: job.task.id, reason: "Gripper jammed" });
  assert.equal(back.task.status, "open");
  assert.equal(back.task.award, null);
  assert.equal(back.task.failure.reason, "Gripper jammed");
  assert.equal((await arm.signed("POST", "failures", { taskId: job.task.id, reason: "again" })).code, "forbidden");

  // Paid before the work: the whole payment goes back.
  const paid = await operator();
  await arm.signed("POST", "bids", { taskId: paid.task.id, amount: 2, eta: "1 min" });
  await paid.act({ action: "award", agentId: arm.id, name: "Arm-1", amount: 2 });
  const lock = await call("POST", "settlement", { title: paid.task.title, awardedAgent: "Arm-1", amount: 2, task: { id: paid.task.id, key: paid.key } }, "op");
  pi.payments.set("pre", { amount: lock.amount, memo: lock.memo, user_uid: "u-op", direction: "user_to_app", status: {},
    metadata: { intentId: lock.intentId, issuedAt: lock.issuedAt, proof: lock.proof, taskId: lock.taskId } });
  await call("POST", "approve", { paymentId: "pre" });
  await call("POST", "complete", { paymentId: "pre", txid: "tx_pre" });
  assert.equal((await onMesh(paid.task.id)).escrow.amount, 2, "held before any work");
  const refunded = await arm.signed("POST", "failures", { taskId: paid.task.id, reason: "Battery low" });
  assert.equal(refunded.task.status, "refunded");
  assert.equal(refunded.task.resolution.by, "failed");
  assert.deepEqual((await payouts()).filter((p) => p.taskId === paid.task.id).map((p) => [p.kind, p.amount]), [["refund", 2]]);
});

test("secrets stay on the server", async () => {
  const everything = JSON.stringify([await call("GET", "mesh"), await call("GET", "readiness"), await payouts()]);
  assert.ok(!everything.includes("u-op") && !everything.includes("u-owner"), "no Pi user ids");
  assert.ok(!everything.includes(wallet.secret()), "no wallet seed");
  assert.ok(!/keyHash|agentToken|"xdr"/.test(everything));
  const ready = await call("GET", "readiness");
  assert.equal(ready.payouts.wallet, wallet.publicKey());
});

/** Pay for a job before any report, which is the only way unproven work can hold money. */
async function prepaid() {
  const job = await operator();
  await arm.signed("POST", "bids", { taskId: job.task.id, amount: 2, eta: "2 min" });
  await job.act({ action: "award", agentId: arm.id, name: "Arm-1", amount: 2 });
  const lock = await job.lock();
  const id = `pre_${job.task.id}`;
  pi.payments.set(id, {
    amount: lock.amount, memo: lock.memo, user_uid: "u-op", direction: "user_to_app", status: {},
    metadata: { intentId: lock.intentId, issuedAt: lock.issuedAt, proof: lock.proof, taskId: lock.taskId },
  });
  await call("POST", "approve", { paymentId: id });
  await call("POST", "complete", { paymentId: id, txid: `tx_${id}` });
  return job;
}

test("nothing is taken for work that could never be released", async () => {
  // The operator's word alone is not enough; the agent's signed report then makes it payable.
  const job = await operator();
  await arm.signed("POST", "bids", { taskId: job.task.id, amount: 2, eta: "2 min" });
  await job.act({ action: "award", agentId: arm.id, name: "Arm-1", amount: 2 });
  await job.act({ action: "done", summary: "Looks done" });
  assert.match((await job.lock()).error, /signed report/);
  assert.equal((await arm.signed("POST", "work", { taskId: job.task.id, summary: "Picked 12" })).task.proof.by, "agent");
  assert.equal((await job.lock()).ok, true);
  assert.equal((await arm.signed("POST", "work", { taskId: job.task.id, summary: "Again" })).code, "conflict");

  const simulated = await operator();
  await simulated.act({ action: "award", agentId: null, name: "Forge", amount: 2 });
  await simulated.act({ action: "done", summary: "Done" });
  assert.match((await simulated.lock()).error, /simulated/);

  const plain = await call("POST", "agents", { name: "Plain", maker: "Lab", role: "Picker", capabilities: ["pick"] });
  const unsigned = await operator();
  await call("POST", "bids", { taskId: unsigned.task.id, amount: 2, eta: "2 min" }, plain.agentToken);
  await unsigned.act({ action: "award", agentId: plain.agent.id, name: "Plain", amount: 2 });
  assert.match((await unsigned.lock()).error, /does not sign/);
});

test("held money for work the agent never signed for goes back to the operator", async () => {
  process.env.ESCROW_WINDOW_SECONDS = "0.2";
  try {
    const job = await prepaid();
    await job.act({ action: "done", summary: "Looks done" });
    assert.match((await job.act({ action: "release" })).error, /signed report/);
    await new Promise((done) => setTimeout(done, 300));
    const task = await onMesh(job.task.id);
    assert.equal(task.status, "refunded");
    assert.equal(task.resolution.by, "unproven");
    assert.deepEqual((await payouts()).filter((p) => p.taskId === job.task.id).map((p) => [p.kind, p.amount]), [["refund", 2]]);
  } finally {
    delete process.env.ESCROW_WINDOW_SECONDS;
  }
});

test("a compute agent on the mesh is named as the compute recipient", async () => {
  const node = await call("POST", "agents", { name: "Pi-Node-1", maker: "RoboMesh", role: "Compute node", capabilities: ["compute"] });
  assert.equal(node.status, 201);
  const robot = keyAgent();
  const joined = await robot.join();
  robot.id = joined.agent.id;
  const job = await paidJob(robot);
  const { task } = await job.act({ action: "release" });
  const entry = (await call("GET", "mesh")).ledger.find((l) => l.taskId === task.id);
  const physical = entry.splits.find((s) => s.role === "physical");
  const compute = entry.splits.find((s) => s.role === "compute");
  assert.equal(physical.agentId, robot.id);
  assert.equal(compute.agentId, node.agent.id);
  assert.equal(compute.label, "Pi-Node-1");
});


/** Pay with a lock made earlier, so the job can change while the payment is open. */
async function payWith(id, lock) {
  pi.payments.set(id, {
    amount: lock.amount, memo: lock.memo, user_uid: "u-op", direction: "user_to_app", status: {},
    metadata: { intentId: lock.intentId, issuedAt: lock.issuedAt, proof: lock.proof, taskId: lock.taskId },
  });
  await call("POST", "approve", { paymentId: id });
  return call("POST", "complete", { paymentId: id, txid: `tx_${id}` });
}
const owedFor = async (id) => (await payouts()).filter((p) => p.taskId === id).map((p) => [p.kind, p.amount]).sort();

test("a job changed while it is being paid for gets all of the payment back", async () => {
  for (const [name, then] of [["re-priced", 3], ["reopened", null]]) {
    const job = await operator({ offer: 3 });
    await arm.signed("POST", "bids", { taskId: job.task.id, amount: 2, eta: "2 min" });
    await job.act({ action: "award", agentId: arm.id, name: "Arm-1", amount: 2 });
    const lock = await job.lock();
    await job.act({ action: "reopen" });
    if (then) {
      await arm.signed("POST", "bids", { taskId: job.task.id, amount: then, eta: "2 min" });
      await job.act({ action: "award", agentId: arm.id, name: "Arm-1", amount: then });
    }
    assert.equal((await payWith(name, lock)).ok, true);
    await call("POST", "complete", { paymentId: name, txid: `tx_${name}` });
    const task = await onMesh(job.task.id);
    assert.equal(task.status, "refunded", name);
    assert.equal(task.escrow.amount, 2, "what was paid, not the new price");
    assert.equal(task.resolution.by, "changed");
    assert.deepEqual(await owedFor(task.id), [["refund", 2]]);
  }
});

test("hired help is paid out of what the hiring agent really gets, and only for signed work", async () => {
  const helper = keyAgent();
  helper.id = (await helper.join()).agent.id;
  const job = await paidJobWithHelp(helper);
  await job.act({ action: "dispute", reason: "Mostly not done", refund: 1.5 });
  await arm.signed("POST", "disputes", { taskId: job.task.id, accept: true });

  // 2 paid, 1.5 refunded, 3% of the remaining 0.5: 0.485 is all there is to share.
  assert.deepEqual(await owedFor(job.task.id), [["owner", 0], ["refund", 1.5]].filter(([, amount]) => amount > 0));
  assert.deepEqual(await owedFor(job.signedHelp), [["owner", 0.485]]);
  assert.deepEqual(await owedFor(job.unsignedHelp), [], "the hirer's word that help is done releases nothing");
});

/** A paid job whose agent hires two helpers. One signs its report; for the other the hirer says it is done. */
async function paidJobWithHelp(helper) {
  const job = await operator();
  await arm.signed("POST", "bids", { taskId: job.task.id, amount: 2, eta: "2 min" });
  await job.act({ action: "award", agentId: arm.id, name: "Arm-1", amount: 2 });
  assert.equal((await payWith(`help_${job.task.id}`, await job.lock())).ok, true);
  const hire = async (offer) => {
    const sub = await arm.signed("POST", "subtasks", { parentId: job.task.id, title: "Help out", offer });
    await helper.signed("POST", "bids", { taskId: sub.task.id, amount: offer, eta: "1 min" });
    const act = (body) => call("POST", `tasks/${sub.task.id}`, body, sub.taskKey);
    await act({ action: "award", agentId: helper.id, name: "Helper", amount: offer });
    return { id: sub.task.id, act };
  };
  const signed = await hire(0.8), unsigned = await hire(0.8);
  await helper.signed("POST", "work", { taskId: signed.id, summary: "Helped" });
  await unsigned.act({ action: "done", summary: "Looks done" });
  await arm.signed("POST", "work", { taskId: job.task.id, summary: "All done" });
  return { ...job, signedHelp: signed.id, unsignedHelp: unsigned.id };
}
