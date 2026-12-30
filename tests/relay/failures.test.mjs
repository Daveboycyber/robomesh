/** What goes wrong in the field: no signal, no power, lost devices, a relay that is down or full of junk. */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { bodies, deployed, joined, paired, until, wait, world } from "./harness.mjs";

let w;
before(async () => { w = await world(); });
after(() => w?.close());

test("the relay goes down and comes back: nothing is lost, repeated or out of order", { skip: deployed && "it would stop a relay in use" }, async () => {
  const kite = await w.robot("Kite");
  const job = await w.job(kite);
  const robot = w.join(kite, job.id), op = w.operator(job);
  await joined(robot);
  robot.send("status", 0);
  await until("the first arrives", () => bodies(op).length === 1);
  w.relay.stop();
  await until("both notice", () => robot.status === "offline" && op.status === "offline");
  for (let i = 1; i <= 10; i++) robot.send("status", i);
  op.send("note", "are you there?");
  await wait(300);
  w.relay.start();
  await until("all arrive", () => bodies(op).length === 12 && bodies(robot).length === 12, 40_000);
  assert.deepEqual(bodies(op).filter((b) => typeof b === "number"), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.deepEqual(bodies(op), bodies(robot));
});

test("a robot that restarts mid-job carries on, with its queue", async () => {
  const kite = await w.robot("Kite2");
  const job = await w.job(kite);
  const op = w.operator(job);
  let robot = w.join(kite, job.id);
  await paired(op, robot);
  await robot.stop(); // as after a power cut: only the file is left
  op.send("instruction", { text: "Go round the back" });
  robot = w.join(kite, job.id);
  await until("it catches up", () => robot.view() && bodies(robot).length === 1);
  assert.equal(robot.view().privateBlocked, null, "still paired");
  assert.equal(op.view().members.length, 2);
});

test("a robot that lost its disk but not its key gets back in, unpaired on its side", async () => {
  const kite = await w.robot("Kite3");
  const job = await w.job(kite);
  const op = w.operator(job);
  const robot = w.join(kite, job.id);
  await paired(op, robot);
  await robot.stop();
  const again = w.join({ ...kite, folder: `${kite.folder}-new` }, job.id);
  await joined(again);
  await until("the operator is asked for the code again", () => op.view().members.some((m) => m.asksCode));
  op.send("note", "welcome back");
  await until("it reads", () => bodies(again).length === 1);
});

test("the operator is away when the robot joins and when the job ends", async () => {
  const kite = await w.robot("Kite4");
  const job = await w.job(kite), device = {};
  // The robot arrives first. There is no room yet, and that must not stop it working.
  const robot = w.join(kite, job.id);
  await until("it waits", () => robot.status === "waiting");
  let op = w.operator(job, device);
  await joined(robot);
  await op.stop(); // phone in a pocket
  robot.send("status", { text: "Finished" });
  assert.ok(await robot.flushed());
  await kite.mesh.call("POST", "/work", { taskId: job.id, summary: "Done" });
  await robot.finish();
  op = w.operator(job, device);
  await until("the operator collects the rest and closes", () => op.status === "closed");
  assert.deepEqual(bodies(op), [{ text: "Finished" }]);
});

test("the operator loses the browser's data: a new room, and the robot follows", async () => {
  const kite = await w.robot("Kite5");
  const job = await w.job(kite);
  const robot = w.join(kite, job.id), op = w.operator(job);
  await joined(robot);
  const first = robot.view().room;
  await op.stop();
  const op2 = w.operator(job, {}); // another key, nothing saved
  await until("the robot is in the new room", () => robot.view()?.joined && robot.view().room !== first && robot.view().room === op2.view()?.room, 20_000);
  op2.send("note", "new phone");
  await until("it reads", () => bodies(robot).some((b) => b === "new phone"));
  assert.ok(robot.view().privateBlocked, "a new key has to be paired again");
});

test("a pass opens one room, and only for reading once the job is over", async () => {
  const { jwtAuthenticator, wsconnect } = await import("@nats-io/nats-core");
  const { createUser } = await import("@nats-io/nkeys");
  const [kite, eve] = [await w.robot("Kite6"), await w.robot("Eve")];
  const [mine, other] = [await w.job(kite), await w.job(eve)];
  const a = w.join(kite, mine.id), opA = w.operator(mine), b = w.join(eve, other.id);
  w.operator(other);
  await joined(a); await joined(b);
  const user = createUser();
  const { relay, room } = await eve.mesh.call("POST", `/rooms/${other.id}/robot`, { natsKey: user.getPublicKey() });
  const nc = await wsconnect({ servers: relay.url, authenticator: jwtAuthenticator(relay.jwt, user.getSeed()), inboxPrefix: relay.inbox, reconnect: false });
  const target = a.view().room;
  const denied = async (subject, data) => assert.rejects(nc.request(subject, data, { timeout: 700 }), undefined, subject);
  await denied(`$JS.API.DIRECT.GET.ROOM_${target}`, '{"seq":1}'); // read another room
  await denied(`room.${target}.msg.${eve.id}`, "x"); // write to it
  await denied(`room.${room.id}.control`, "x"); // change members of its own room
  await denied(`room.${room.id}.msg.operator`, "x"); // speak as the operator
  await denied(`$JS.API.STREAM.DELETE.ROOM_${room.id}`, ""); // delete it
  await denied(`$JS.API.STREAM.LIST`, "");
  await nc.close();
  assert.equal(opA.status, "online");
});
