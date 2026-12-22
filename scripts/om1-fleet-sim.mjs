#!/usr/bin/env node
/**
 * Autonomous OM1-Style Fleet Simulator for RoboMesh.
 *
 * Registers 3 simulated OpenMind OM1 robots with Ed25519 machine identities,
 * polls GET /api/mesh for open/awarded missions, submits signed bids via
 * POST /api/bids, and attests signed execution proofs via POST /api/work.
 *
 * Usage:
 *   node scripts/om1-fleet-sim.mjs
 *   node scripts/om1-fleet-sim.mjs --base-url http://localhost:3000 --poll-ms 2500
 *   node scripts/om1-fleet-sim.mjs --once
 */

import crypto from "node:crypto";
import { canonicalBidPayload, canonicalWorkPayload } from "../api/_lib/meshStore.mjs";

const FLEET_PROFILES = [
  {
    name: "OM1-Go2",
    maker: "OpenMind",
    role: "Quadruped scout",
    capabilities: ["om1", "inspect", "lidar", "navigate-indoor"],
    priceFactor: 0.78,
    eta: "4 min",
    telemetry: () => "lidar: ok; slam-drift: 0.02m; battery: 86%",
  },
  {
    name: "OM1-Drone-1",
    maker: "Fieldline",
    role: "Aerial survey drone",
    capabilities: ["om1", "aerial", "multispectral", "mapping"],
    priceFactor: 0.72,
    eta: "3 min",
    telemetry: () => "alt: 18m; multispectral: captured; battery: 79%",
  },
  {
    name: "OM1-Courier-4",
    maker: "Harborworks",
    role: "Last-mile rover",
    capabilities: ["om1", "outdoor", "package", "doorstep", "pallet"],
    priceFactor: 0.84,
    eta: "5 min",
    telemetry: () => "rfid: confirmed; payload-seal: intact; battery: 91%",
  },
];

function parseArgs(argv) {
  const opts = {
    baseUrl: (process.env.ROBOMESH_URL || "http://localhost:3000").replace(/\/+$/, ""),
    pollMs: 2500,
    once: false,
    cycles: Infinity,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--base-url" && argv[i + 1]) {
      opts.baseUrl = argv[++i].replace(/\/+$/, "");
    } else if (arg === "--poll-ms" && argv[i + 1]) {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n >= 250) opts.pollMs = n;
    } else if (arg === "--cycles" && argv[i + 1]) {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n >= 1) opts.cycles = Math.floor(n);
    } else if (arg === "--once") {
      opts.once = true;
      opts.cycles = 1;
    } else if (arg === "--help" || arg === "-h") {
      console.log(
        "Usage: node scripts/om1-fleet-sim.mjs [--base-url URL] [--poll-ms MS] [--cycles N] [--once]"
      );
      process.exit(0);
    }
  }
  return opts;
}

function signPayload(privateKey, payload) {
  return crypto.sign(null, Buffer.from(payload, "utf8"), privateKey).toString("base64");
}

function capabilityMatches(task, profile) {
  const text = `${task.title || ""} ${task.description || ""}`.toLowerCase();
  return profile.capabilities.some((cap) => {
    const token = cap.split("-")[0];
    return token.length >= 3 && text.includes(token);
  });
}

async function jsonRequest(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      ...(options.headers || {}),
    },
  });
  const data = await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || `Request failed (${res.status}) for ${url}`);
  }
  return data;
}

async function registerBot(baseUrl, profile) {
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const publicKeyPem = publicKey.export({ format: "pem", type: "spki" }).toString().trim();

  const data = await jsonRequest(`${baseUrl}/api/agents`, {
    method: "POST",
    body: JSON.stringify({
      name: profile.name,
      maker: profile.maker,
      role: profile.role,
      capabilities: profile.capabilities,
      publicKey: publicKeyPem,
      endpoint: `${baseUrl}/simulated/${profile.name.toLowerCase()}`,
    }),
  });

  console.log(
    `[registered] ${data.agent.name} (${data.agent.id}) · Ed25519 ${data.agent.keyFingerprint}`
  );

  return {
    profile,
    agent: data.agent,
    agentToken: data.agentToken,
    privateKey,
  };
}

async function runCycle(baseUrl, fleet, seenBids, seenWork) {
  const meshData = await jsonRequest(`${baseUrl}/api/mesh`);
  const tasks = meshData?.mesh?.tasks || [];

  for (const task of tasks) {
    // 1. Submit signed execution proof for tasks awarded to a bot in this fleet.
    if ((task.status === "working" || task.status === "awarded") && task.awardedTo) {
      const bot = fleet.find((b) => b.agent.id === task.awardedTo);
      if (!bot) continue;
      const workKey = `${bot.agent.id}:${task.id}`;
      if (seenWork.has(workKey)) continue;

      const summary = `${bot.agent.name} completed "${task.title}"`;
      const telemetry = bot.profile.telemetry();
      const outputHash = `sha256:${crypto
        .createHash("sha256")
        .update(`${task.id}|${bot.agent.id}|${telemetry}`)
        .digest("hex")
        .slice(0, 24)}`;

      const signature = signPayload(
        bot.privateKey,
        canonicalWorkPayload({
          taskId: task.id,
          agentId: bot.agent.id,
          summary,
          telemetry,
          outputHash,
        })
      );

      const res = await jsonRequest(`${baseUrl}/api/work`, {
        method: "POST",
        headers: { Authorization: `Bearer ${bot.agentToken}` },
        body: JSON.stringify({
          taskId: task.id,
          summary,
          telemetry,
          outputHash,
          signature,
        }),
      });
      seenWork.add(workKey);
      console.log(
        `[verified] ${bot.agent.name} -> ${task.id} ("${task.title}") · digest ${res.executionProof.proofDigest.slice(0, 12)}…`
      );
      continue;
    }

    // 2. Bid competitively on open / negotiating tasks (once per bot per round).
    if (task.status === "open" || task.status === "negotiating") {
      const matches = fleet.filter((b) => capabilityMatches(task, b.profile));
      const bidders = matches.length ? matches : [fleet[0]];

      for (const bot of bidders) {
        const bidKey = `${bot.agent.id}:${task.id}:r${task.round}`;
        if (seenBids.has(bidKey)) continue;
        const alreadyActive = (task.bids || []).some(
          (bid) => bid.agentId === bot.agent.id && bid.active && bid.round === task.round
        );
        if (alreadyActive) {
          seenBids.add(bidKey);
          continue;
        }

        const ceiling = task.counterAmount != null ? Number(task.counterAmount) : Number(task.amount);
        const amount = Math.max(0.05, Number((ceiling * bot.profile.priceFactor).toFixed(2)));
        const eta = bot.profile.eta;
        const signature = signPayload(
          bot.privateKey,
          canonicalBidPayload({
            taskId: task.id,
            agentId: bot.agent.id,
            amount,
            eta,
            round: task.round,
          })
        );

        await jsonRequest(`${baseUrl}/api/bids`, {
          method: "POST",
          headers: { Authorization: `Bearer ${bot.agentToken}` },
          body: JSON.stringify({
            taskId: task.id,
            agentId: bot.agent.id,
            amount,
            eta,
            note: "om1-sim signed",
            signature,
          }),
        });
        seenBids.add(bidKey);
        console.log(
          `[bid] ${bot.agent.name} -> ${task.id} r${task.round}: ${amount.toFixed(2)} π (${eta})`
        );
      }
    }
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  console.log(`Starting OM1-style fleet simulator against ${opts.baseUrl}`);

  const fleet = [];
  for (const profile of FLEET_PROFILES) {
    fleet.push(await registerBot(opts.baseUrl, profile));
  }

  let stopping = false;
  const stop = () => {
    stopping = true;
    console.log("\nStopping OM1-style fleet simulator.");
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);

  const seenBids = new Set();
  const seenWork = new Set();

  for (let cycle = 1; cycle <= opts.cycles && !stopping; cycle++) {
    try {
      await runCycle(opts.baseUrl, fleet, seenBids, seenWork);
    } catch (err) {
      console.error(`[cycle ${cycle}] ${err instanceof Error ? err.message : String(err)}`);
    }
    if (cycle < opts.cycles && !stopping) {
      await new Promise((resolve) => setTimeout(resolve, opts.pollMs));
    }
  }

  console.log(`Done (${fleet.length} bots active).`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
