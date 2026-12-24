// Run it with: node small-agent.mjs
import { createServer } from "node:http";

// The only site that may call this robot from a browser.
const SITE = process.env.SITE ?? "https://robomesh.vercel.app";

const card = {
  protocol: "robomesh/1",
  name: "Scout-1",
  maker: "You",
  role: "Inspection robot",
  capabilities: ["inspect"],
};

function answer(message) {
  // 1. Who are you?
  if (!message) return card;

  // 2. What would you charge?
  if (message.type === "bid") {
    const amount = message.task.offer * 0.85;
    const tooLow = message.limit !== null && message.limit < amount;
    return tooLow ? { decline: true } : { amount, eta: "5 min" };
  }

  // 3. You have the job. Move the robot here.
  console.log("Starting:", message.task.title);
  return { ok: true };
}

createServer(async (req, res) => {
  const { origin } = req.headers;
  if (origin && origin !== SITE) return res.writeHead(403).end();
  res.setHeader("Access-Control-Allow-Origin", SITE);
  res.setHeader("Access-Control-Allow-Headers", "content-type");
  res.setHeader("Access-Control-Allow-Private-Network", "true");
  try {
    let body = "";
    for await (const part of req) body += part;
    const reply = req.method === "OPTIONS" ? {} : answer(body && JSON.parse(body));
    res.end(JSON.stringify(reply));
  } catch {
    res.writeHead(400).end();
  }
}).listen(Number(process.env.PORT ?? 4000), "127.0.0.1");
