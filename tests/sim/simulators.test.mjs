/**
 * The three connectors against real simulators, each in an encrypted room over a real relay:
 * ROS 2 turtlesim, PX4 with Gazebo, and an A2A agent. Slow, and needs more than npm install:
 *   SIM=ros2,a2a,px4 PYTHON=<a venv with mavsdk, a2a-sdk[http-server] and uvicorn>/bin/python npm run test:sim
 * PX4 with Gazebo wants about 2 GB of free memory.
 */
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { bodies, deployed, until, world } from "../relay/harness.mjs";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const SIM = (process.env.SIM ?? "").split(",");
const PYTHON = process.env.PYTHON ?? "python3";
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
const started = [], containers = [];
let w;

function run(command, args, env = {}) {
  const child = spawn(command, args, { cwd: ROOT, env: { ...process.env, ...env } });
  child.said = "";
  for (const s of [child.stdout, child.stderr]) s.on("data", (d) => { child.said += d; });
  started.push(child);
  return child;
}
function container(name, ...args) {
  const full = `robomesh-sim-test-${process.pid}-${name}`;
  docker("run", "-d", "--name", full, ...args);
  containers.push(full);
  return full;
}
const connector = (name, env) => run("node", [`connectors/${name}`], { ROBOMESH_URL: w.site, POLL_MS: "500", AGENT_KEY_FILE: join(w.folder, `${name.replace("/", "-")}.agent.key`), ...env });

/** Post, award, pair, talk, and see it through. Returns everything said in the room. */
async function job(robot, { title, needs, offer = 3, instruction, moves, ms }) {
  try {
    const { task, taskKey: key } = await w.call("POST", "/tasks", { title, requester: "Ada", offer, needs });
    const now = async () => (await w.call("GET", "/mesh")).tasks.find((t) => t.id === task.id);
    const bid = await until("it bids", async () => (await now()).bids[0], 30_000);
    await w.call("POST", `/tasks/${task.id}`, { action: "award", agentId: bid.agentId, name: "Robot", amount: bid.amount }, key);
    const op = w.operator({ id: task.id, key });
    const code = await until("it prints a code", () => /RoboMesh: ([A-Z2-9-]{23})/.exec(robot.said)?.[1], 20_000);
    await until("it is in the room", () => op.view()?.members.some((m) => m.id === bid.agentId));
    op.pair(bid.agentId, code);
    op.send("instruction", { text: instruction });
    await until("it answers the instruction", () => op.view().messages.some((m) => m.kind === "note"), 20_000);
    await until("the job is done", async () => (await now()).status === "verified", ms);
    await until("the room closes", () => op.status === "closed");
    const places = op.view().messages.filter((m) => m.kind === "location");
    if (moves !== null) assert.equal(places.length > 0, moves, `${places.length} positions`);
    return { said: bodies(op), proof: (await now()).proof };
  } catch (error) {
    error.message += `\nThe connector said:\n${robot.said.slice(-3000)}`;
    throw error;
  }
}

before(async () => { w = await world(); });
after(async () => {
  for (const child of started) child.kill("SIGINT");
  if (containers.length) docker("rm", "-f", "-v", ...containers);
  await w?.close();
});

describe("simulators", { concurrency: true }, () => {
  test("ROS 2: turtlesim drives to a place, its position only in the room", { skip: !SIM.includes("ros2") }, async () => {
    const sim = container("ros2", "-p", "127.0.0.1::9090", "robomesh-ros2-sim");
    const port = docker("port", sim, "9090").split(":").at(-1);
    await until("the simulator starts", () => fetch(`http://127.0.0.1:${port}`).then(() => true, (e) => e.cause?.code !== "ECONNREFUSED" && e.cause?.code !== "ECONNRESET" && e.cause?.code !== "UND_ERR_SOCKET"), 40_000);
    const { said, proof } = await job(connector("ros2/agent.mjs", { ROSBRIDGE_URL: `ws://127.0.0.1:${port}` }), {
      title: "Bring parts to rack 4", needs: "navigate-indoor", instruction: "Mind the wet floor", ms: 90_000,
      moves: deployed ? null : true, // with a far relay this short trip can end before they pair, so its position stays on the robot
    });
    assert.ok(said.some((b) => b.text?.includes("cannot change course")));
    assert.ok(proof.signatureVerified);
  });

  test("A2A: the agent gets the instruction and its answer comes back", { skip: !SIM.includes("a2a") }, async () => {
    run(PYTHON, ["connectors/a2a/sample_agent.py"], { PORT: "19999", WORK_SECONDS: "12" });
    await until("the agent starts", () => fetch("http://127.0.0.1:19999/.well-known/agent-card.json").then((r) => r.ok, () => false), 30_000);
    const { said } = await job(connector("a2a/bridge.mjs", { A2A_URL: "http://127.0.0.1:19999" }), {
      title: "Inspect rack 4", needs: "inspect", instruction: "Look at the top shelf first", moves: false, ms: 60_000,
    });
    assert.ok(said.some((b) => b.text === "Noted: Look at the top shelf first"), JSON.stringify(said));
  });

  test("PX4: a drone flies out and back in Gazebo", { skip: !SIM.includes("px4") }, async () => {
    container("px4", "--network", "host", "-i", "-t", "jonasvautherin/px4-gazebo-headless:latest", "127.0.0.1", "127.0.0.1");
    await job(connector("px4/agent.mjs", { PYTHON }), {
      title: "Inspect the roof 25m north 10m west at 12m", needs: "aerial", instruction: "Stay clear of the mast", moves: true, ms: 300_000,
    });
  });
});
