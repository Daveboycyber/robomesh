import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createApp } from "../server/app.ts";
import { splitOf } from "../server/mesh/mesh.service.ts";

test("splitOf records an 80/20 physical/compute split that sums to the owner amount", () => {
  const s = splitOf(10, 0, 300);
  assert.equal(s.fee, 0.3);
  assert.equal(s.owner, 9.7);
  assert.equal(+(s.physical + s.compute).toFixed(7), s.owner);
  assert.equal(s.physical, 7.76);
  assert.equal(s.compute, 1.94);
});

test("splitOf keeps the whole owner amount on a full refund", () => {
  const s = splitOf(5, 5, 300);
  assert.equal(s.owner, 0);
  assert.equal(s.physical, 0);
  assert.equal(s.compute, 0);
  assert.equal(s.refund, 5);
});

let app, base;
before(async () => {
  Object.assign(process.env, { PI_NETWORK_API_KEY: "test-key", PHYSICAL_SHARE: "0.8" });
  app = await createApp();
  await app.listen(0, "127.0.0.1");
  base = await app.getUrl();
});
after(() => app?.close());

test("MCP initialize and tools/list answer JSON-RPC", async () => {
  const init = await fetch(`${base}/api/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }),
  });
  const body = await init.json();
  assert.equal(body.ok, true);
  assert.equal(body.jsonrpc, "2.0");
  assert.equal(body.result.serverInfo.name, "robomesh-mcp");

  const listed = await fetch(`${base}/api/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
  });
  const tools = await listed.json();
  const names = tools.result.tools.map((t) => t.name);
  assert.deepEqual(names, ["discover_robots", "broadcast_task", "award_bid", "verify_execution", "list_context", "delegate_subtask"]);
});

test("MCP broadcast_task posts a task and returns its key", async () => {
  const res = await fetch(`${base}/api/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0", id: 3, method: "tools/call",
      params: { name: "broadcast_task", arguments: { title: "Inspect dock 4", amount: 2, capability: "inspect" } },
    }),
  });
  const body = await res.json();
  const text = body.result.content[0].text;
  const data = JSON.parse(text);
  assert.equal(data.task.title, "Inspect dock 4");
  assert.equal(data.task.needs, "inspect");
  assert.match(data.taskKey, /^[a-f0-9]{48}$/);
});
