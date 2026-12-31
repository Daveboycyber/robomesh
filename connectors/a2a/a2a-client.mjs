/**
 * A small client for the Agent2Agent (A2A) protocol, JSON-RPC binding. It speaks version 1.0
 * (SendMessage, GetTask, ROLE_USER, TASK_STATE_*) and 0.3 (message/send, tasks/get, kind: ...),
 * whichever the agent card says, and gives back the same shapes for both.
 */
import { randomUUID } from "node:crypto";

const TIMEOUT_MS = 30_000;
const TERMINAL = new Set(["completed", "failed", "canceled", "rejected"]);
/** Asking for these means a person must step in, which a paid job on the mesh cannot wait for. */
const STUCK = new Set(["input-required", "auth-required"]);

/** "TASK_STATE_INPUT_REQUIRED" and "input-required" both become "input-required". */
export const stateOf = (s) => String(s ?? "unknown").replace(/^TASK_STATE_/, "").toLowerCase().replace(/_/g, "-");

/** Parts in either version: { text } / { data } (1.0) or { kind: "text", text } / { kind: "data", data } (0.3). */
export function readParts(parts = []) {
  const texts = [], data = [];
  for (const p of parts) {
    if (typeof p?.text === "string") texts.push(p.text);
    else if (p?.data !== undefined) data.push(p.data);
  }
  return { text: texts.join("\n"), data };
}

/** Load an agent card and work out where and how to talk to the agent. */
export async function connect(base, { token, fetchImpl = fetch } = {}) {
  const root = base.replace(/\/+$/, "");
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  let card;
  for (const path of ["/.well-known/agent-card.json", "/.well-known/agent.json"]) {
    const response = await fetchImpl(root + path, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) }).catch(() => null);
    if (response?.ok) { card = await response.json(); break; }
  }
  if (!card) throw new Error(`No A2A agent card at ${root}/.well-known/agent-card.json`);

  let url, version;
  if (Array.isArray(card.supportedInterfaces)) {
    const jsonrpc = card.supportedInterfaces.find((i) => /^jsonrpc$/i.test(i.protocolBinding ?? ""));
    if (!jsonrpc) throw new Error(`${card.name} does not offer the JSON-RPC binding`);
    url = jsonrpc.url;
    version = jsonrpc.protocolVersion || "1.0";
  } else {
    const transport = card.preferredTransport ?? "JSONRPC";
    url = /^jsonrpc$/i.test(transport) ? card.url : card.additionalInterfaces?.find((i) => /^jsonrpc$/i.test(i.transport))?.url;
    if (!url) throw new Error(`${card.name} does not offer the JSON-RPC binding`);
    version = card.protocolVersion || "0.3";
  }
  // Cards often say localhost or 0.0.0.0; reach it the way we reached the card.
  const target = new URL(url, root);
  if (["0.0.0.0", "localhost", "127.0.0.1"].includes(target.hostname)) {
    const from = new URL(root);
    target.hostname = from.hostname;
    target.port = target.port || from.port;
  }
  return agentClient({ card, url: target.href, v1: !version.startsWith("0."), headers, fetchImpl });
}

function agentClient({ card, url, v1, headers, fetchImpl }) {
  async function rpc(method, params) {
    const response = await fetchImpl(url, {
      method: "POST", signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: { "Content-Type": "application/json", ...(v1 ? { "A2A-Version": "1.0" } : {}), ...headers },
      body: JSON.stringify({ jsonrpc: "2.0", id: randomUUID(), method, params }),
    }).catch(() => { throw new Error(`${card.name} did not answer at ${url}`); });
    const body = await response.json().catch(() => null);
    if (body?.error) throw new Error(`${card.name}: ${body.error.message ?? "error"} (${body.error.code})`);
    if (!body || !("result" in body)) throw new Error(`${card.name} sent an unreadable answer (${response.status})`);
    return body.result;
  }

  /** A task or a message, read the same way whatever the version. */
  function normal(result) {
    const task = v1 ? result.task : result.kind === "task" ? result : null;
    const message = v1 ? result.message : result.kind === "message" ? result : null;
    if (task) {
      const said = readParts(task.status?.message?.parts);
      const made = (task.artifacts ?? []).map((a) => ({ name: a.name, ...readParts(a.parts) }));
      return { kind: "task", id: task.id, contextId: task.contextId, state: stateOf(task.status?.state), text: said.text, data: said.data, artifacts: made, raw: task };
    }
    if (message) return { kind: "message", ...readParts(message.parts), raw: message };
    throw new Error(`${card.name} answered with neither a task nor a message`);
  }

  return {
    card,
    url,
    version: v1 ? "1.0" : "0.3",

    /** Send text, and optionally structured data, as one message. */
    async send(text, data) {
      const parts = v1
        ? [{ text }, ...(data === undefined ? [] : [{ data, mediaType: "application/json" }])]
        : [{ kind: "text", text }, ...(data === undefined ? [] : [{ kind: "data", data }])];
      const message = v1
        ? { messageId: randomUUID(), role: "ROLE_USER", parts }
        : { kind: "message", messageId: randomUUID(), role: "user", parts };
      return normal(await rpc(v1 ? "SendMessage" : "message/send", { message }));
    },

    async get(id) {
      return normal(v1 ? { task: await rpc("GetTask", { id }) } : await rpc("tasks/get", { id }));
    },

    /** Ask it to stop a task. Agents may refuse. */
    cancel: (id) => rpc(v1 ? "CancelTask" : "tasks/cancel", { id }),

    /** Wait for a task to finish. Throws if it fails, is refused, or needs a person. */
    async finish(first, { everyMs = 2000, timeoutMs = 15 * 60_000, onState, signal } = {}) {
      let current = first;
      const until = Date.now() + timeoutMs;
      let last = "";
      for (;;) {
        if (current.kind === "message") return current;
        if (current.state !== last) { last = current.state; onState?.(current); }
        if (TERMINAL.has(current.state) || STUCK.has(current.state)) break;
        if (signal?.aborted) { await this.cancel(current.id).catch(() => {}); throw new Error("the job was called off"); }
        if (Date.now() > until) throw new Error(`${card.name} took too long`);
        await new Promise((done) => setTimeout(done, everyMs));
        current = await this.get(current.id);
      }
      if (current.state !== "completed") {
        throw new Error(`${card.name} ended the task ${current.state}${current.text ? `: ${current.text}` : ""}`);
      }
      return current;
    },
  };
}
