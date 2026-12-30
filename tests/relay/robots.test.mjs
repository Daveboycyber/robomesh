/** Robots as people really run them: a Python program on the native agent, and a Node.js connector. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { runAgent } from "../../connectors/lib/mesh-agent.mjs";
import { bodies, deployed, until, world } from "./harness.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const BUILT = ["release", "debug"].map((d) => join(ROOT, "comms/target", d, "robomesh-robot")).find(existsSync);
let w;
before(async () => { w = await world(); });
after(() => w?.close());

async function hire(title, name) {
  const { task, taskKey } = await w.call("POST", "/tasks", { title, requester: "Ada", offer: 1, needs: "inspect" });
  const bid = await until("it bids", async () => (await w.call("GET", "/mesh")).tasks.find((t) => t.id === task.id).bids[0]);
  await w.call("POST", `/tasks/${task.id}`, { action: "award", agentId: bid.agentId, name, amount: bid.amount }, taskKey);
  return { id: task.id, key: taskKey, robot: bid.agentId };
}
const statusOf = async (job) => (await w.call("GET", "/mesh")).tasks.find((t) => t.id === job.id);

test("a Python robot: pairs by the code it prints, streams its location, answers, reports", { skip: !BUILT && "build it first: cd comms && cargo build -p robomesh-robot" }, async () => {
  const folder = join(w.folder, "python");
  const robot = spawn("python3", [join(ROOT, "examples/room_robot.py")], {
    env: { ...process.env, ROBOMESH_URL: w.site, ROBOT_FOLDER: folder, ROBOMESH_ROBOT: BUILT, POLL_MS: "300", STEPS: "6", AGENT_NAME: "Scout-1" },
  });
  let said = "";
  robot.stderr.on("data", (d) => { said += d; });
  robot.stdout.on("data", (d) => { said += d; });
  try {
    const job = await hire("Inspect the roof", "Scout-1");
    const op = w.operator(job);
    const code = await until(`it prints a code: ${said}`, () => /RoboMesh: ([A-Z2-9-]{23})/.exec(said)?.[1]);
    assert.ok(!bodies(op).some((b) => "x" in b), "no location before pairing");
    op.pair(job.robot, code);
    op.send("instruction", { text: "Check the gutter" });
    await until("its location arrives", () => bodies(op).some((b) => b.y === 2));
    await until("it answers", () => bodies(op).some((b) => b.text === "Got it: Check the gutter"));
    await until("it reports", async () => (await statusOf(job)).status === "verified", 20_000);
    await until("the room closes", () => op.status === "closed");
    assert.equal(bodies(op).find((b) => b.text !== "Check the gutter").text, "On my way", "said before the room was open");
    assert.equal(bodies(op).at(-1).text, "Done");
    assert.ok(!readdirSync(folder).includes(`${job.id}.room.json`), "the robot's keys are deleted");
    const hopeless = await hire("An impossible climb", "Scout-1");
    await until("it gives the job back", async () => (await statusOf(hopeless)).failure?.reason.includes("the way is blocked"));
  } catch (error) {
    error.message += `\nThe robot said:\n${said}`;
    throw error;
  } finally {
    robot.kill("SIGINT");
  }
});

test("a Node.js connector: works with a room, and just the same when the relay is down", async () => {
  const stop = new AbortController(), said = [];
  let steps = deployed ? 40 : 6; // long enough for a far relay to open the room
  const running = runAgent({
    card: { name: "Turtle", maker: "ROS 2", role: "Mobile robot", capabilities: ["inspect"], kind: "simulator" },
    site: w.site, keyFile: join(w.folder, "turtle.agent.key"), everyMs: 200, signal: stop.signal, log: (t) => said.push(t),
    price: async (task) => task.offer * 0.8,
    async work(task, progress, room) {
      room.onMessage(({ body }) => { progress(`asked: ${body.text}`); });
      for (let i = 0; i < steps; i++) { progress(`step ${i}`); room.location({ x: i }); await new Promise((r) => setTimeout(r, 400)); }
      return { summary: "Reached the dock" };
    },
  });
  try {
    const job = await hire("Go to the dock", "Turtle");
    const op = w.operator(job);
    const code = await until("it prints a code", () => said.map((t) => /RoboMesh: ([A-Z2-9-]{23})/.exec(t)?.[1]).find(Boolean));
    await until("the operator sees it", () => op.view()?.members.some((m) => m.id === job.robot));
    op.pair(job.robot, code);
    await until("location", () => bodies(op).some((b) => "x" in b));
    await until("closed", () => op.status === "closed");
    for (const step of ["step 0", `step ${steps - 1}`]) assert.ok(bodies(op).some((b) => b.text === step), step);

    if (deployed) return; // it would stop a relay in use
    w.relay.stop();
    steps = 2;
    const dark = await hire("Go to the gate", "Turtle");
    await until("it reports with no relay", async () => (await statusOf(dark)).status === "verified", 25_000);
  } finally {
    stop.abort();
    await running;
  }
});
