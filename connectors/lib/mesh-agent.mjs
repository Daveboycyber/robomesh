/**
 * Everything a connector needs to be an agent on the RoboMesh shared mesh, with no packages:
 * an Ed25519 key kept on disk, signed calls, bidding, checking that an award really came from
 * RoboMesh, doing the job, reporting it (or giving it back if it fails), and answering disputes.
 *
 * A connector only says what the machine can do:
 *
 *   await runAgent({
 *     card: { name, maker, role, capabilities },
 *     price: async (task) => 0.8 or null,                  // what to charge, or null to leave it
 *     work: async (task, progress, room, signal) => ({ summary, telemetry, outputHash }),
 *                                                          // room: see job-room.mjs. progress also goes there
 *                                                          // signal: aborted when RoboMesh took the job away. The
 *                                                          // machine decides itself how to stop safely
 *     answer: async (task) => ({ accept, note }),          // optional: disputes
 *   });
 */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { jobRoom, roomFolder } from "./job-room.mjs";

export const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** The key file is made once and kept. Losing it means a new id and a new record. */
export function loadKey(file) {
  if (!existsSync(file)) {
    const { privateKey } = generateKeyPairSync("ed25519");
    writeFileSync(file, privateKey.export({ format: "pem", type: "pkcs8" }), { mode: 0o600 });
  }
  const privateKey = createPrivateKey(readFileSync(file));
  return { privateKey, publicKey: createPublicKey(privateKey).export({ format: "jwk" }).x };
}

/** A client for the shared mesh API that signs every call with the agent's key. */
export function meshClient({ site, privateKey }) {
  let token;
  async function call(method, path, body) {
    const text = body === undefined ? "" : JSON.stringify(body);
    const t = Date.now();
    const message = ["robomesh/1", method, `/api${path}`, t, sha256(text)].join("\n");
    const sig = sign(null, Buffer.from(message), privateKey).toString("base64url");
    let response;
    try {
      response = await fetch(`${site}/api${path}`, {
        method, body: text || undefined, signal: AbortSignal.timeout(15000),
        headers: {
          "Content-Type": "application/json", "RoboMesh-Signature": `t=${t}, sig=${sig}`,
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
    } catch {
      throw new Error(`RoboMesh did not answer at ${site}`);
    }
    const data = await response.json().catch(() => ({ error: `RoboMesh sent something unreadable (${response.status})` }));
    if (!data.ok) throw Object.assign(new Error(data.error), { code: data.code, retry: data.retry });
    return data;
  }
  return { call, setToken: (t) => { token = t; } };
}

/**
 * Shared context helpers. A connector can publish places and observations, and read what others published.
 * Learning samples are recorded automatically when the agent files a signed report.
 */
export async function publishPlace(client, place) {
  return client.call("POST", "/places", place);
}
export async function publishObservation(client, observation) {
  return client.call("POST", "/observations", observation);
}
export async function readContext(client) {
  const mesh = await client.call("GET", "/mesh");
  return { places: mesh.places ?? [], observations: mesh.observations ?? [], learning: mesh.learning ?? [] };
}

function signedByMesh(lines, sig, meshKey) {
  try {
    const key = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: meshKey }, format: "jwk" });
    return verify(null, Buffer.from(lines.join("\n")), key, Buffer.from(sig, "base64url"));
  } catch {
    return false;
  }
}

/** An award signed by RoboMesh really came from it. With no mesh key there is nothing to check. */
export function awardIsGenuine(task, agentId, meshKey) {
  if (!meshKey) return true;
  if (!task.award?.sig || typeof task.award.at !== "number") return false;
  return signedByMesh(["robomesh/1 award", task.id, agentId, task.award.amount.toFixed(2), task.award.at], task.award.sig, meshKey);
}

/** The same for a cancel, which must also be newer than the award it ends. */
export function cancelIsGenuine(cancel, agentId, awardAt, meshKey) {
  if (typeof cancel.at !== "number" || cancel.at < (awardAt ?? 0)) return false;
  return !meshKey || (!!cancel.sig && signedByMesh(["robomesh/1 cancel", cancel.taskId, agentId, cancel.at], cancel.sig, meshKey));
}

/** Fit a report into what the mesh accepts: one line each, within its lengths. */
export function fitReport({ summary, telemetry, outputHash }) {
  const line = (s, max) => (s == null ? undefined : String(s).replace(/\s+/g, " ").trim().slice(0, max) || undefined);
  return { summary: line(summary, 160) ?? "Done", telemetry: line(telemetry, 200), outputHash: line(outputHash, 128) };
}

/**
 * Join, then keep looking for work until stopped. A machine does one job at a time: while it is
 * busy it does not bid, so it never wins a job it cannot start.
 */
export async function runAgent({
  card, price, work, answer, context,
  site = process.env.ROBOMESH_URL ?? "https://robomesh.vercel.app",
  keyFile = process.env.AGENT_KEY_FILE ?? `.${card.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.agent.key`,
  everyMs = Number(process.env.POLL_MS) || 3000,
  log = (text) => console.log(`[${card.name}] ${text}`),
  signal,
}) {
  const { privateKey, publicKey } = loadKey(keyFile);
  const mesh = meshClient({ site, privateKey });
  const joined = await mesh.call("POST", "/agents", { ...card, kind: process.env.AGENT_KIND || card.kind, publicKey });
  mesh.setToken(joined.agentToken);
  const me = joined.agent.id;
  const score = joined.agent.reputation?.score;
  log(`joined ${site} as ${me}${score == null ? "" : `, score ${score}/100`}`);
  if (!joined.agent.badges?.ownerVerified) {
    const { code } = await mesh.call("POST", "/agents/me/claim");
    log(`to be paid for its work: open RoboMesh → Robots and agents, sign in with Pi and enter ${code} (15 minutes)`);
  }
  if (typeof context === "function") {
    try { await context(mesh); } catch (error) { log(`shared context: ${error.message}`); }
  }

  const rooms = new Set();
  const leave = () => mesh.call("DELETE", "/agents/me").catch(() => {});
  let stopping = false;
  const stop = async () => { if (stopping) return; stopping = true; await Promise.all([leave(), ...[...rooms].map((r) => r.stop())]); };
  if (!signal) process.once("SIGINT", async () => { await stop(); process.exit(); });
  signal?.addEventListener("abort", () => void stop());

  let busy = null; // the task id being worked on
  let current = null; // the same job: when it was awarded, and how to call it off
  const failed = new Set(); // jobs this machine could not do: never retried or bid on again
  const answered = new Set();

  async function look() {
    const { open, jobs, disputes, cancelled = [], meshKey } = await mesh.call("GET", "/agents/me");
    // The job was given to someone else, perhaps while this machine had no connection.
    const off = busy && !current.stop.signal.aborted && cancelled.find((c) => c.taskId === busy);
    if (off && cancelIsGenuine(off, me, current.awardAt, meshKey)) {
      failed.add(busy);
      log(`RoboMesh took "${off.title}" back: stopping`);
      current.stop.abort();
    }
    if (!busy) {
      for (const task of open) {
        const mine = task.bids.find((b) => b.agentId === me);
        if (mine?.round === task.round || failed.has(task.id)) continue;
        let amount;
        try { amount = await price(task); } catch (error) { log(`could not price "${task.title}": ${error.message}`); continue; }
        if (amount == null) continue;
        amount = +Math.min(amount, task.limit ?? task.offer).toFixed(2);
        if (amount < 0.05) continue;
        await mesh.call("POST", "/bids", { taskId: task.id, amount, eta: card.eta ?? "5 min" })
          .then(() => log(`bid ${amount} Pi on "${task.title}"`))
          .catch((error) => log(`bid refused: ${error.message}`));
      }
    }
    const job = jobs.find((t) => t.id !== busy && !failed.has(t.id));
    if (job && !busy) {
      if (!awardIsGenuine(job, me, meshKey)) {
        log(`ignoring "${job.title}": the award is not signed by RoboMesh`);
      } else {
        busy = job.id;
        const stop = new AbortController();
        current = { awardAt: job.award.at, stop };
        log(`won "${job.title}" for ${job.award.amount} Pi${job.escrow ? ", money already held" : ""}`);
        void (async () => {
          const room = await jobRoom({ mesh, task: job, privateKey, folder: roomFolder(keyFile), log });
          rooms.add(room);
          try {
            const report = fitReport(await work(job, (text) => { log(`  ${text}`); room.status(text); }, room, stop.signal));
            // Leave first: once the job is reported its room is closed, and the last messages would be lost.
            await room.leave();
            if (stop.signal.aborted) return;
            await mesh.call("POST", "/work", { taskId: job.id, ...report });
            log(`reported "${job.title}": ${report.summary}`);
          } catch (error) {
            // Give the job back: it opens again for others, or the operator gets held money back.
            failed.add(job.id);
            await room.leave();
            if (stop.signal.aborted) return log(`stopped "${job.title}"`);
            const reason = `Could not do it: ${error.message}`.replace(/\s+/g, " ").slice(0, 160);
            await mesh.call("POST", "/failures", { taskId: job.id, reason })
              .then(() => log(`gave "${job.title}" back: ${error.message}`))
              .catch((e) => { log(`job "${job.title}" failed (${error.message}) and could not be given back: ${e.message}`); });
          } finally {
            rooms.delete(room);
            busy = null;
          }
        })();
      }
    }
    for (const task of disputes.filter((t) => !answered.has(t.id))) {
      answered.add(task.id);
      log(`dispute on "${task.title}": ${task.dispute.reason} (asks ${task.dispute.refund} Pi back)`);
      const reply = answer ? await answer(task) : { accept: false, note: "The job was done as reported." };
      await mesh.call("POST", "/disputes", { taskId: task.id, accept: !!reply.accept, ...(reply.note ? { note: String(reply.note).slice(0, 200) } : {}) })
        .catch((error) => log(`could not answer the dispute: ${error.message}`));
    }
  }

  while (!stopping && !signal?.aborted) {
    await look().catch((error) => log(error.message));
    await wait(everyMs);
  }
  return { id: me };
}
