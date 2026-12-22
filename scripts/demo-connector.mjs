#!/usr/bin/env node
/**
 * One-command connector proof. Starts the API, a signed fleet, and posts a task.
 * Exits 0 only when an agent bids, wins, and files a signed report.
 *
 *   npm run demo:connector
 */
import { spawn } from "node:child_process";
import { once } from "node:events";

const port = Number(process.env.DEMO_PORT) || 3099;
const site = `http://127.0.0.1:${port}`;
const children = [];

function run(cmd, args, env = {}) {
  const child = spawn(cmd, args, {
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, ...env },
    detached: true,
  });
  children.push(child);
  child.stdout.on("data", (b) => process.stdout.write(b));
  child.stderr.on("data", (b) => process.stderr.write(b));
  return child;
}

function killTree(child, signal) {
  try { process.kill(-child.pid, signal); } catch { try { child.kill(signal); } catch { /* already gone */ } }
}
async function stop() {
  for (const child of children) killTree(child, "SIGTERM");
  await Promise.race([
    Promise.all(children.map((c) => once(c, "exit").catch(() => {}))),
    new Promise((r) => setTimeout(r, 1500)),
  ]);
  for (const child of children) if (child.exitCode === null) killTree(child, "SIGKILL");
}

async function ready() {
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`${site}/api/readiness`);
      if (res.ok) return;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("The API did not start.");
}

process.on("SIGINT", () => { void stop().then(() => process.exit(1)); });

try {
  console.log(`Starting RoboMesh API on ${site}`);
  run("./node_modules/.bin/tsx", ["--tsconfig", "server/tsconfig.json", "server/main.ts"], { API_PORT: String(port) });
  await ready();

  console.log("Starting the signed OM1 fleet");
  run("node", ["scripts/om1-fleet-sim.mjs", "--base-url", site, "--poll-ms", "500"]);
  await new Promise((r) => setTimeout(r, 1500));

  console.log("Posting a task and waiting for a signed report");
  const poster = run("node", ["connectors/post-task.mjs", "Inspect dock 4", "inspect", "2"], {
    ROBOMESH_URL: site,
    WAIT_BIDS_MS: "20000",
    WAIT_WORK_MS: "30000",
  });
  const [code] = await once(poster, "exit");
  if (code !== 0) throw new Error(`post-task exited ${code}`);
  console.log("Connector proof passed: a signed agent bid, won, and reported.");
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await stop();
}
