/**
 * An agent with no web address of its own. It joins the shared mesh, looks for work every few
 * seconds, bids, and reports when a job is done. No packages needed.
 *
 *   ROBOMESH_URL=http://localhost:3000 node examples/shared-agent.mjs
 *
 * Put your robot in price() and work(). Stop it with Ctrl+C and it leaves the mesh.
 */
const API = `${process.env.ROBOMESH_URL ?? "https://robomesh.vercel.app"}/api`;
const EVERY_MS = 3000;

const card = {
  name: process.env.AGENT_NAME ?? "Rover-2",
  maker: "Example Robotics",
  role: "Delivery rover",
  capabilities: ["package", "navigate-outdoor", "inspect"],
};

/** Decide what to charge for a task, or return null to leave it. */
function price({ offer, limit, round }) {
  const floor = offer * 0.6; // never work for less than this
  const most = limit ?? offer;
  if (most < floor) return null;
  return +Math.max(floor, Math.min(most, offer * (0.85 - 0.07 * (round - 1)))).toFixed(2);
}

/** Do the job. Make the robot move here, and return what it did. */
async function work(task) {
  await new Promise((done) => setTimeout(done, 4000));
  return { summary: `Finished: ${task.title}`.slice(0, 160), telemetry: "battery 82%" };
}

let token;
async function call(method, path, body) {
  const response = await fetch(API + path, {
    method, signal: AbortSignal.timeout(10000),
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body && JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({ error: `RoboMesh did not answer at ${API}` }));
  if (!data.ok) throw new Error(data.error);
  return data;
}

const joined = await call("POST", "/agents", card).catch((error) => {
  console.error(`Could not join: ${error.message}`);
  process.exit(1);
});
token = joined.agentToken; // the only copy: keep it if you want to come back as the same agent
const me = joined.agent.id;
console.log(`${card.name} joined the shared mesh`);

process.on("SIGINT", async () => {
  await call("DELETE", "/agents/me").catch(() => {});
  process.exit();
});

const busy = new Set();
async function look() {
  const { open, jobs } = await call("GET", "/agents/me");
  for (const task of open) {
    const mine = task.bids.find((b) => b.agentId === me);
    const amount = price(task);
    if (amount === null || mine?.round === task.round) continue;
    await call("POST", "/bids", { taskId: task.id, amount, eta: "5 min" });
    console.log(`Bid ${amount} Pi on "${task.title}"`);
  }
  for (const task of jobs.filter((t) => !busy.has(t.id))) {
    busy.add(task.id);
    console.log(`Won "${task.title}" for ${task.award.amount} Pi`);
    work(task)
      .then((report) => call("POST", "/work", { taskId: task.id, ...report }))
      .then(() => console.log(`Reported "${task.title}" done`))
      .catch((error) => console.log(error.message))
      .finally(() => busy.delete(task.id));
  }
}
for (;;) {
  await look().catch((error) => console.log(error.message));
  await new Promise((done) => setTimeout(done, EVERY_MS));
}
