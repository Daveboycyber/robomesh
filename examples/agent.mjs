/**
 * A complete RoboMesh agent in one file. No packages needed.
 *
 *   node examples/agent.mjs
 *
 * Then, in RoboMesh: Robots > Add a robot or agent > Connect yours > http://localhost:4000
 *
 * To put a real robot on the mesh, keep the web part and replace price() and start() with calls
 * to your robot: a ROS 2 action, a LeRobot script, a drone SDK, or an AI agent.
 */
import { createServer } from "node:http";

const PORT = Number(process.env.PORT ?? 4000);
const ALLOWED = (process.env.ALLOWED_ORIGINS ?? "http://localhost:3000,https://robomesh.vercel.app,https://robomeshfjx4977.pinet.com").split(",");

const card = {
  protocol: "robomesh/1",
  name: process.env.AGENT_NAME ?? "Scout-1",
  maker: "Example Robotics",
  role: "Inspection robot",
  capabilities: ["inspect", "navigate-indoor", "mapping"],
};

/** Decide what to charge. Return null to decline. */
function price({ task, round, limit }) {
  const floor = task.offer * 0.6; // never work for less than this
  const wanted = task.offer * (0.85 - 0.07 * (round - 1));
  if (limit !== null && limit < floor) return null;
  return { amount: Math.max(floor, Math.min(wanted, limit ?? Infinity)), eta: "5 min" };
}

/** You won the job. Make the robot move here. */
function start(task) {
  console.log(`Starting "${task.title}" for ${task.amount} Pi`);
}

async function readJson(req) {
  let text = "";
  for await (const part of req) {
    text += part;
    if (text.length > 10_000) throw new Error("too large");
  }
  return JSON.parse(text);
}

createServer(async (req, res) => {
  const origin = req.headers.origin;
  const headers = {
    "Content-Type": "application/json",
    Vary: "Origin",
    ...(ALLOWED.includes(origin) ? {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Headers": "content-type",
      "Access-Control-Allow-Private-Network": "true",
    } : {}),
  };
  const send = (status, data) => res.writeHead(status, headers).end(data ? JSON.stringify(data) : undefined);
  if (req.method === "OPTIONS") return send(204);
  if (req.method === "GET") return send(200, card);
  // Browsers on other sites cannot place orders with this agent.
  if (req.method !== "POST" || (origin && !ALLOWED.includes(origin))) return send(403, { error: "not allowed" });
  try {
    const message = await readJson(req);
    if (message.type === "bid") return send(200, price(message) ?? { decline: true });
    if (message.type === "award") { start(message.task); return send(200, { ok: true }); }
    send(400, { error: "unknown message" });
  } catch {
    send(400, { error: "could not read that" });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`${card.name} is listening on http://localhost:${PORT}`));
