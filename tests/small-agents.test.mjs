import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { test } from "node:test";

/* The landing page shows these two files, so they have to work as shown. */
const SITE = "https://robomesh.vercel.app";
const freePort = () => new Promise((done) => {
  const s = createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => done(port)); });
});

async function check(command, file) {
  const port = await freePort(), url = `http://127.0.0.1:${port}`;
  const child = spawn(command, [file], { env: { ...process.env, PORT: String(port), SITE }, stdio: "ignore" });
  try {
    let card;
    for (let i = 0; i < 100 && !card; i++) {
      card = await fetch(url, { headers: { Origin: SITE } }).then((r) => r.json()).catch(() => null);
      if (!card) await new Promise((r) => setTimeout(r, 50));
    }
    assert.equal(card?.protocol, "robomesh/1");
    assert.ok(card.name && card.capabilities.length);
    const post = (body, origin = SITE) => fetch(url, { method: "POST", headers: { Origin: origin, "Content-Type": "application/json" }, body });
    const bid = (limit) => JSON.stringify({ protocol: "robomesh/1", type: "bid", round: 1, limit, lowestBid: null, task: { id: "t1", title: "Inspect rack 4", offer: 0.8 } });
    const offer = await (await post(bid(null))).json();
    assert.ok(offer.amount > 0 && offer.amount <= 0.8 && offer.eta);
    assert.deepEqual(await (await post(bid(0.1))).json(), { decline: true });
    const award = await post(JSON.stringify({ protocol: "robomesh/1", type: "award", task: { id: "t1", title: "Inspect rack 4", amount: 0.68 } }));
    assert.deepEqual(await award.json(), { ok: true });
    assert.equal(award.headers.get("access-control-allow-origin"), SITE);
    assert.equal((await fetch(url, { method: "OPTIONS", headers: { Origin: SITE } })).status, 200);
    assert.equal((await post(bid(null), "https://elsewhere.example")).status, 403);
    assert.equal((await post("{not json")).status, 400);
    assert.equal((await fetch(url)).status, 200, "still running after a bad message");
  } finally {
    child.kill();
  }
}

test("the Node.js agent on the landing page answers all three messages", () => check(process.execPath, "examples/small-agent.mjs"));
test("the Python agent on the landing page answers all three messages",
  { skip: spawnSync("python3", ["--version"]).status !== 0 && "python3 is not installed" }, () => check("python3", "examples/small_agent.py"));
