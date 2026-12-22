/**
 * Try a connector without the app: post a task, award the best bid, and wait for the report.
 *
 *   ROBOMESH_URL=http://localhost:3000 node connectors/post-task.mjs "Go to dock" navigate-indoor 1.5
 *
 * Arguments: the task title, the capability it needs, and the offer in Pi (1 by default).
 * Nothing is paid: that needs Pi Browser. The task is cancelled if nobody bids.
 */
const SITE = process.env.ROBOMESH_URL ?? "http://localhost:3000";
const [title, needs, offer = "1"] = process.argv.slice(2);
if (!title) { console.error('Usage: node connectors/post-task.mjs "<title>" [capability] [offer]'); process.exit(1); }
const WAIT_BIDS_MS = Number(process.env.WAIT_BIDS_MS) || 15000;
const WAIT_WORK_MS = Number(process.env.WAIT_WORK_MS) || 10 * 60_000;
const wait = (ms) => new Promise((done) => setTimeout(done, ms));

async function call(method, path, body, key) {
  const response = await fetch(`${SITE}/api${path}`, {
    method, body: body && JSON.stringify(body),
    headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
  });
  const data = await response.json();
  if (!data.ok) throw new Error(data.error);
  return data;
}
const find = async (id) => (await call("GET", "/mesh")).tasks.find((t) => t.id === id);

const { task, taskKey } = await call("POST", "/tasks", { title, requester: "post-task.mjs", offer: Number(offer), needs: needs || null });
console.log(`Posted "${task.title}" (${task.id}) for up to ${task.offer} Pi${task.needs ? `, needs ${task.needs}` : ""}`);

let bids = [];
for (const until = Date.now() + WAIT_BIDS_MS; Date.now() < until && !bids.length; await wait(1000)) bids = (await find(task.id)).bids;
await wait(1500); // let slower agents answer too
const { agents } = await call("GET", "/mesh");
bids = (await find(task.id)).bids;
if (!bids.length) {
  await call("POST", `/tasks/${task.id}`, { action: "cancel" }, taskKey);
  console.log("Nobody bid, so the task was cancelled. Is the connector running, and does the title name a place it knows?");
  process.exit(1);
}
for (const b of bids) {
  const a = agents.find((x) => x.id === b.agentId);
  console.log(`  bid ${b.amount} Pi, ${b.eta} from ${a?.name ?? b.agentId}${a?.badges?.signed ? " (signed)" : ""}`);
}
const best = bids[0]; // the mesh ranks them by price and record
const winner = agents.find((a) => a.id === best.agentId);
await call("POST", `/tasks/${task.id}`, { action: "award", agentId: best.agentId, name: winner?.name ?? "Agent", amount: best.amount }, taskKey);
console.log(`Awarded to ${winner?.name} at ${best.amount} Pi. Waiting for the report…`);

for (const until = Date.now() + WAIT_WORK_MS; Date.now() < until; await wait(2000)) {
  const t = await find(task.id);
  if (t.status === "verified") {
    console.log(`Reported: ${t.proof.summary}`);
    if (t.proof.telemetry) console.log(`  telemetry: ${t.proof.telemetry}`);
    if (t.proof.outputHash) console.log(`  output hash: ${t.proof.outputHash}`);
    console.log(`  signed by the agent: ${t.proof.signed ? "yes" : "no"}`);
    process.exit(0);
  }
  if (t.status !== "working") { console.log(`The task is now ${t.status}.`); process.exit(1); }
}
console.log("No report in time.");
process.exit(1);
