/** A real relay (NATS in Docker), a real API, and robots and operators to use them. */
import { execFileSync, spawnSync } from "node:child_process";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { RoomLink } from "../../comms/client/link.mjs";
import { loadRoom, robotRoom } from "../../comms/client/node.mjs";
import { meshClient } from "../../connectors/lib/mesh-agent.mjs";
import { createApp } from "../../server/app.ts";
import { Store } from "../../server/store/store.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
export const hasDocker = spawnSync("docker", ["info"], { stdio: "ignore" }).status === 0;
export const wait = (ms) => new Promise((done) => setTimeout(done, ms));
export async function until(what, check, ms = 8_000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error(`Never happened: ${what}`);
    await wait(40);
  }
}
const freePort = () => new Promise((done) => { const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => done(port)); }); });

export async function world() {
  const port = await freePort(), folder = mkdtempSync(join(tmpdir(), "robomesh-rooms-")), name = `robomesh-relay-test-${process.pid}-${port}`;
  execFileSync(process.execPath, ["comms/relay/setup.mjs", join(folder, "relay"), `ws://127.0.0.1:${port}`], { cwd: ROOT });
  docker("create", "--name", name, "-p", `127.0.0.1:${port}:9222`, "nats:2.12-alpine", "-c", "/nats.conf");
  docker("cp", join(folder, "relay/nats.conf"), `${name}:/nats.conf`);
  docker("start", name);
  const env = Object.fromEntries(readFileSync(join(folder, "relay/relay.env"), "utf8").trim().split("\n").map((l) => l.split(/=(.*)/s).slice(0, 2)));
  Object.assign(process.env, env, { MESH_SIGNING_KEY: randomBytes(32).toString("base64url") });
  await until("the relay starts", () => docker("logs", name) !== null && spawnSync("docker", ["logs", name], { encoding: "utf8" }).stderr.includes("Server is ready"));
  const app = await createApp();
  app.get(Store).count = async () => 1; // everyone here shares one address and asks very often
  await app.listen(0, "127.0.0.1");
  const site = (await app.getUrl()).replace("[::1]", "127.0.0.1");
  const links = [];

  async function call(method, path, body, key) {
    const r = await fetch(`${site}/api${path}`, { method, body: body && JSON.stringify(body), headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) } });
    const data = await r.json();
    if (!data.ok) throw Object.assign(new Error(data.error), { code: data.code, retry: data.retry });
    return data;
  }
  async function robot(robotName, capability = "inspect") {
    const { privateKey, publicKey } = generateKeyPairSync("ed25519");
    const mesh = meshClient({ site, privateKey });
    const { agent, agentToken } = await mesh.call("POST", "/agents", { name: robotName, maker: "Lab", role: "Robot", capabilities: [capability], publicKey: publicKey.export({ format: "jwk" }).x });
    mesh.setToken(agentToken);
    return { id: agent.id, name: robotName, mesh, identity: Buffer.from(privateKey.export({ format: "jwk" }).d, "base64url"), folder: join(folder, agent.id) };
  }
  /** Post a job and award it. With `by`, it is a part of a job that robot hands out. */
  async function job(worker, title = "Inspect rack 4", by = null, parentId = null) {
    const { task, taskKey } = by ? await by.mesh.call("POST", "/subtasks", { parentId, title, offer: 0.3 }) : await call("POST", "/tasks", { title, requester: "Ada", offer: 1 });
    await worker.mesh.call("POST", "/bids", { taskId: task.id, amount: 0.3, eta: "5 min" });
    await call("POST", `/tasks/${task.id}`, { action: "award", agentId: worker.id, name: worker.name, amount: 0.3 }, taskKey);
    return { id: task.id, key: taskKey };
  }
  function join_(r, taskId, more = {}) {
    const events = [];
    const link = robotRoom({ mesh: r.mesh, taskId, identity: r.identity, folder: r.folder, pollMs: 150, onEvent: (e) => events.push(e), ...more });
    link.events = events;
    links.push(link);
    void link.start();
    return link;
  }
  function operator(task, device = {}) {
    device.identity ??= randomBytes(32);
    device.pairs ??= [];
    const events = [];
    const link = new RoomLink({
      Room: loadRoom(), side: "operator", identity: device.identity, pollMs: 150, onEvent: (e) => events.push(e),
      api: {
        ask: (input) => call("POST", `/rooms/${task.id}/operator`, { publicKey: publicKeyOf(device.identity), ...input }, task.key),
        progress: (input) => call("POST", `/rooms/${task.id}/progress`, input, task.key),
        receipt: (receipt) => call("POST", `/rooms/${task.id}/receipts`, receipt),
      },
      storage: { load: async () => device.saved ?? null, save: async (b) => { device.saved = b; }, remove: async () => { device.saved = null; } },
      pairs: { load: async () => device.pairs, save: async (k) => { device.pairs = k; } },
    });
    link.events = events;
    links.push(link);
    void link.start();
    return link;
  }
  return {
    call, robot, job, join: join_, operator, site, folder, env,
    decide: (task, agentId, action) => call("POST", `/rooms/${task.id}/members`, { agentId, action }, task.key),
    streams: () => JSON.parse(docker("exec", name, "wget", "-qO-", "http://127.0.0.1:8222/jsz?streams=1&accounts=1")).account_details?.flatMap((a) => a.stream_detail?.map((s) => s.name) ?? []) ?? [],
    relay: { stop: () => docker("stop", "-t", "1", name), start: () => docker("start", name) },
    async close() {
      await Promise.all(links.map((l) => l.stop()));
      await app.close();
      docker("rm", "-f", "-v", name);
      rmSync(folder, { recursive: true, force: true });
    },
  };
}
import * as wasm from "../../comms/pkg/room.js";
export const publicKeyOf = (seed) => { loadRoom(); return wasm.publicKey(seed); };
export const bodies = (link) => link.view().messages.map((m) => JSON.parse(m.body));
export const joined = (link) => until("a member joins", () => link.view()?.joined && link.view().members.length > 1 && link.status === "online");
export async function paired(op, robot) {
  await joined(robot);
  const me = robot.view().members.find((m) => m.me).id;
  await until("the operator sees the robot", () => op.view().members.some((m) => m.id === me));
  op.pair(me, robot.view().pairCode);
  await until("they pair", () => op.view().members.find((m) => m.id === me).paired && robot.view().members.find((m) => m.role === "operator").paired);
}
