/**
 * Puts a PX4 or ArduPilot drone on the RoboMesh shared mesh. For each job it wins it runs fly.py
 * (MAVSDK), which takes off, flies to the point, holds, returns and lands, then reports the flight.
 *
 *   pip install mavsdk
 *   MAVSDK_URL=udpin://0.0.0.0:14540 ROBOMESH_URL=http://localhost:3000 node connectors/px4/agent.mjs
 *
 * Where to fly comes from the task title: "Inspect the roof 40m north 20m east at 15m", or a place
 * from PLACES_FILE (JSON: { "roof": { "north": 40, "east": 20, "alt": 15 } }). Others get no bid.
 * Price: BASE_PI plus PI_PER_M for each metre there and back (0.3 and 0.005 by default), within
 * the offer. Points beyond MAX_RANGE_M (300 by default) get no bid.
 * PYTHON is the Python that has mavsdk installed (python3 by default).
 */
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { runAgent } from "../lib/mesh-agent.mjs";
import { flightOffset, loadPlaces, namedPlace } from "../lib/places.mjs";

const env = process.env;
const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ALT = Number(env.DEFAULT_ALT) || 15;
const MAX_ALT = 120; // the usual legal ceiling for small drones

export const where = (title, places) => namedPlace(title, places) ?? flightOffset(title);

export function quote(task, point, { base = 0.3, perM = 0.005, range = 300 } = {}) {
  const out = Math.hypot(point.north ?? 0, point.east ?? 0);
  if (out > range || (point.alt ?? DEFAULT_ALT) > MAX_ALT) return null;
  const cost = base + perM * 2 * out;
  const most = task.limit ?? task.offer;
  if (cost > most) return null;
  return +Math.max(cost, Math.min(most, task.offer * 0.9 - 0.05 * (task.round - 1))).toFixed(2);
}

/** Run one flight. Resolves with the report; rejects with the reason it could not fly. */
export function flyOnce(point, progress, { moved = () => {}, python = env.PYTHON ?? "python3", script = join(HERE, "fly.py"), hold = Number(env.HOLD_S) || 5 } = {}) {
  const job = { north: point.north ?? 0, east: point.east ?? 0, alt: point.alt ?? DEFAULT_ALT, hold };
  return new Promise((resolve, reject) => {
    const child = spawn(python, ["-I", script, JSON.stringify(job)], { stdio: ["ignore", "pipe", "pipe"], env });
    let result = null, problem = null, lastErr = "";
    createInterface({ input: child.stdout }).on("line", (line) => {
      let event;
      try { event = JSON.parse(line); } catch { return; }
      if (event.event === "progress") progress(event.text);
      else if (event.event === "at") moved({ lat: event.lat, lon: event.lon, alt: event.alt });
      else if (event.event === "done") result = event;
      else if (event.event === "error") problem = event.message;
    });
    child.stderr.on("data", (d) => { lastErr = String(d).trim().split("\n").pop() ?? lastErr; });
    child.on("error", (error) => reject(new Error(`could not start ${python}: ${error.message}`)));
    child.on("close", (code) => {
      if (result) resolve({ summary: result.summary, telemetry: result.telemetry, outputHash: result.outputHash });
      else reject(new Error(problem ?? (lastErr || `the flight script stopped (${code})`)));
    });
  });
}

export async function start() {
  const places = loadPlaces(env.PLACES_FILE, {});
  const rates = { base: Number(env.BASE_PI) || 0.3, perM: Number(env.PI_PER_M) || 0.005, range: Number(env.MAX_RANGE_M) || 300 };
  console.log(`[px4] drone at ${env.MAVSDK_URL ?? "udpin://0.0.0.0:14540"}, range ${rates.range} m. Places: ${Object.keys(places).join(", ") || "offsets only, like \"40m north 20m east\""}`);
  await runAgent({
    card: {
      name: env.AGENT_NAME ?? "X500-Drone",
      maker: env.AGENT_MAKER ?? "PX4",
      role: "Quadcopter (PX4, MAVSDK)",
      capabilities: env.CAPABILITIES ? env.CAPABILITIES.split(",").map((c) => c.trim()) : ["aerial", "inspect", "survey"],
      eta: "3 min",
    },
    async price(task) {
      const point = where(task.title, places);
      return point ? quote(task, point, rates) : null;
    },
    async work(task, progress, room) {
      room.onMessage(({ kind, body }) => { if (kind === "instruction") { progress(`asked: ${body.text}`); room.send("note", { text: "Received. This drone finishes the flight it is on; use its own controller to stop it." }); } });
      const point = where(task.title, places);
      if (!point) throw new Error("the title names no point to fly to");
      progress(`flying to ${point.name}`);
      // Called off in the air? It still finishes and lands: that is the safe way for it to stop.
      return flyOnce(point, progress, { moved: room.location });
    },
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  start().catch((error) => { console.error(`[px4] ${error.message}`); process.exit(1); });
}
