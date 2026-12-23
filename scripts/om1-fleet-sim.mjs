#!/usr/bin/env node
/**
 * Autonomous OM1-style fleet simulator for RoboMesh.
 *
 * Registers simulated robots and a compute node with Ed25519 identities on the live NestJS
 * mesh, bids on open tasks they can do, and reports the work they win.
 * Signing matches the connectors: every call carries RoboMesh-Signature.
 *
 * Usage:
 *   node scripts/om1-fleet-sim.mjs
 *   node scripts/om1-fleet-sim.mjs --base-url http://localhost:3000 --poll-ms 2500
 *   node scripts/om1-fleet-sim.mjs --once
 */

import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runAgent } from "../connectors/lib/mesh-agent.mjs";

const FLEET = [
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
  {
    name: "OM1-Compute",
    maker: "RoboMesh",
    role: "Compute node",
    capabilities: ["compute"],
    priceFactor: 0,
    eta: "always",
    telemetry: () => "node: ready",
  },
];

function parseArgs(argv) {
  const opts = {
    baseUrl: (process.env.ROBOMESH_URL || "http://localhost:3000").replace(/\/+$/, ""),
    pollMs: 2500,
    once: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--base-url" && argv[i + 1]) opts.baseUrl = argv[++i].replace(/\/+$/, "");
    else if (arg === "--poll-ms" && argv[i + 1]) {
      const n = Number(argv[++i]);
      if (Number.isFinite(n) && n >= 250) opts.pollMs = n;
    } else if (arg === "--once") opts.once = true;
    else if (arg === "--help" || arg === "-h") {
      console.log("Usage: node scripts/om1-fleet-sim.mjs [--base-url URL] [--poll-ms MS] [--once]");
      process.exit(0);
    }
  }
  return opts;
}

function fits(bot, task) {
  if (!task.needs) return true;
  const need = String(task.needs).toLowerCase();
  return bot.capabilities.some((c) => c.toLowerCase() === need || need.includes(c.toLowerCase()));
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const dir = mkdtempSync(join(tmpdir(), "om1-fleet-"));
  const signal = opts.once ? AbortSignal.timeout(opts.pollMs + 500) : undefined;
  console.log(`Starting OM1-style fleet simulator against ${opts.baseUrl}`);

  await Promise.all(FLEET.map((bot) => runAgent({
    card: { name: bot.name, maker: bot.maker, role: bot.role, capabilities: bot.capabilities, eta: bot.eta, kind: "simulator" },
    site: opts.baseUrl,
    keyFile: join(dir, `${bot.name.toLowerCase()}.agent.key`),
    everyMs: opts.pollMs,
    signal,
    price: async (task) => (bot.capabilities.includes("compute") || !fits(bot, task) ? null : +(task.offer * bot.priceFactor).toFixed(2)),
    work: async (task) => ({
      summary: `${bot.name} completed "${task.title}"`,
      telemetry: bot.telemetry(),
      outputHash: generateKeyPairSync("ed25519").publicKey.export({ format: "jwk" }).x.slice(0, 32),
    }),
    answer: async () => ({ accept: false, note: "The simulated job was done as reported." }),
  })));

  console.log(`Done (${FLEET.length} bots).`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
