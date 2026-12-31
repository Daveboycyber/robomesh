/**
 * Puts any Agent2Agent (A2A) agent on the RoboMesh shared mesh. The bridge reads the agent's card,
 * joins as it, bids for it, sends it the jobs it wins, and reports what it made.
 *
 *   A2A_URL=http://localhost:9999 ROBOMESH_URL=http://localhost:3000 node connectors/a2a/bridge.mjs
 *
 * Pricing: if the agent lists a skill with the id or tag "robomesh-quote", the bridge asks it for
 * a price (see README). Otherwise it bids PRICE_RATIO of the offer (0.85 by default).
 *
 * Settings: A2A_TOKEN (sent as Bearer, if the agent needs one), CAPABILITIES (comma list, instead of
 * the card's skills), PRICE_RATIO, ROBOMESH_URL, AGENT_KEY_FILE.
 */
import { fileURLToPath } from "node:url";
import { runAgent, sha256 } from "../lib/mesh-agent.mjs";
import { connect } from "./a2a-client.mjs";

const QUOTE = "robomesh-quote";

/** What the card says the agent can do, as mesh capabilities. */
export function capabilitiesOf(card, override) {
  if (override) return override.split(",").map((c) => c.trim().toLowerCase()).filter(Boolean).slice(0, 8);
  const all = (card.skills ?? []).flatMap((s) => [s.id, ...(s.tags ?? [])]);
  const caps = [...new Set(all.map((c) => String(c).toLowerCase().trim().slice(0, 30)).filter((c) => c && c !== QUOTE))];
  if (!caps.length) throw new Error(`${card.name} lists no skills. Set CAPABILITIES.`);
  return caps.slice(0, 8);
}

export const quotes = (card) => (card.skills ?? []).some((s) => s.id === QUOTE || s.tags?.includes(QUOTE));

/** The task as the agent sees it: what to do, and the terms. */
const brief = (task) => ({ robomesh: "task", id: task.id, title: task.title, needs: task.needs, offer: task.offer, limit: task.limit, round: task.round });

/** The first structured answer, from a reply message or from the task it started. */
async function firstData(agent, answer) {
  const done = answer.kind === "message" ? answer : await agent.finish(answer, { everyMs: 500, timeoutMs: 20_000 });
  return done.data[0] ?? done.artifacts?.flatMap((a) => a.data)[0];
}

export function bridge(agent, { priceRatio = 0.85 } = {}) {
  const { card } = agent;
  const asks = quotes(card);
  return {
    card: {
      name: card.name.slice(0, 40),
      maker: (card.provider?.organization || "A2A agent").slice(0, 40),
      role: (card.description || "A2A agent").replace(/\s+/g, " ").slice(0, 40),
      capabilities: capabilitiesOf(card, process.env.CAPABILITIES),
      eta: "10 min",
    },

    async price(task) {
      if (!asks) return +(task.offer * priceRatio).toFixed(2);
      const answer = await agent.send(`Quote for RoboMesh task: ${task.title}`, { ...brief(task), robomesh: "quote" });
      const reply = await firstData(agent, answer);
      if (!reply || reply.decline) return null;
      const amount = Number(reply.amount);
      return Number.isFinite(amount) ? amount : null;
    },

    async work(task, progress, room, signal) {
      // What the operator says in the room goes to the agent, and its answer comes back.
      room?.onMessage(async ({ kind, body }) => {
        if (kind !== "instruction") return;
        const answer = await agent.send(String(body.text), { ...brief(task), robomesh: "instruction" });
        room.send("note", { text: (answer.text || "Received.").slice(0, 1000) });
      });
      const first = await agent.send(task.title, { ...brief(task), amount: task.award.amount });
      const done = await agent.finish(first, { signal, onState: (t) => progress(`${card.name}: ${t.state}${t.text ? `, ${t.text}` : ""}`) });
      const made = done.kind === "task" ? done.artifacts : [];
      const said = [done.text, ...made.map((a) => a.text)].filter(Boolean).join(" ").trim();
      const data = made.flatMap((a) => a.data);
      return {
        summary: said || `${card.name} completed the task`,
        telemetry: data.length ? JSON.stringify(data[0]) : `a2a ${agent.version} task ${done.id ?? "message"}`,
        // Fingerprint of everything the agent handed back, so the report can be matched to it later.
        outputHash: sha256(JSON.stringify(done.raw)),
      };
    },

    async answer(task) {
      if (!asks) return { accept: false, note: `${card.name} completed the task as reported.` };
      const answer = await agent.send(`Dispute on RoboMesh task: ${task.title}`, { ...brief(task), robomesh: "dispute", reason: task.dispute.reason, refund: task.dispute.refund });
      const reply = await firstData(agent, answer);
      return { accept: !!reply?.accept, note: reply?.note ?? answer.text };
    },
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const url = process.env.A2A_URL;
  if (!url) { console.error("Set A2A_URL to the A2A agent's address, such as http://localhost:9999"); process.exit(1); }
  const agent = await connect(url, { token: process.env.A2A_TOKEN });
  console.log(`[a2a] ${agent.card.name}, A2A ${agent.version}, at ${agent.url}`);
  const b = bridge(agent, { priceRatio: Number(process.env.PRICE_RATIO) || 0.85 });
  await runAgent({ card: b.card, price: b.price, work: b.work, answer: b.answer }).catch((error) => {
    console.error(`[a2a] ${error.message}`);
    process.exit(1);
  });
}
