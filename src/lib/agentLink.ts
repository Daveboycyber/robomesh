/**
 * The RoboMesh agent protocol, version 1. Any robot or agent with a web address can join:
 *
 *   GET  <address>                        -> { protocol, name, maker, role, capabilities }
 *   POST <address> { type: "bid", ... }   -> { amount, eta } or { decline: true }
 *   POST <address> { type: "award", ... } -> { ok: true }
 *
 * Calls go straight from this browser to the agent. Answers are untrusted: every field is
 * checked and cut to length, and no cookies or sign-in details are ever sent.
 */
import type { Agent, Task } from "@/types";
import { MAX_PI, MIN_PI } from "./mesh";

const PROTOCOL = "robomesh/1";
const MAX_REPLY = 20000;

export type Bid = { amount: number; eta: string };
export type BidReply = { kind: "bid"; bid: Bid } | { kind: "decline" } | { kind: "lost"; why: string };

const word = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** https anywhere, or http on this computer. */
export function readAddress(input: string): { url: string } | { error: string } {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    return { error: "Enter a full address, like https://robot.example.com/mesh." };
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.username || url.password) return { error: "Leave user names and passwords out of the address." };
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    return { error: "The address must start with https://, or be on this computer." };
  }
  url.hash = "";
  return { url: url.href };
}

async function call(url: string, body: unknown, timeoutMs: number): Promise<Record<string, unknown>> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: body ? "POST" : "GET",
      headers: body ? { "Content-Type": "application/json" } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", cache: "no-store", signal: abort.signal,
    });
    if (!response.ok) throw new Error(`answered with error ${response.status}`);
    const text = await response.text();
    if (text.length > MAX_REPLY) throw new Error("sent too much data");
    let data: unknown;
    try { data = JSON.parse(text); } catch { throw new Error("sent something that is not JSON"); }
    if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error("sent an answer we could not read");
    return data as Record<string, unknown>;
  } catch (error) {
    if (abort.signal.aborted) throw new Error("did not answer in time");
    if (error instanceof TypeError) throw new Error("could not be reached");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

const why = (error: unknown) => (error instanceof Error ? error.message : "could not be reached");

export type Card = Pick<Agent, "name" | "maker" | "role" | "capabilities" | "kind">;

/** Read an agent's card. Also used as its heartbeat. */
export async function readCard(url: string, timeoutMs = 6000): Promise<{ card: Card } | { error: string }> {
  try {
    const data = await call(url, null, timeoutMs);
    if (data.protocol !== PROTOCOL) return { error: `That address answered, but not as a ${PROTOCOL} agent.` };
    const name = word(data.name, 40);
    if (!name) return { error: "That agent did not give its name." };
    const capabilities = (Array.isArray(data.capabilities) ? data.capabilities : [])
      .map((c) => word(c, 30).toLowerCase()).filter(Boolean).slice(0, 8);
    return {
      card: {
        name, maker: word(data.maker, 40) || "Unknown maker", role: word(data.role, 40) || "Agent",
        capabilities: capabilities.length ? capabilities : ["general"],
        kind: (["device", "simulator", "software"] as const).find((k) => k === data.kind),
      },
    };
  } catch (error) {
    const reason = why(error);
    return {
      error: `The agent ${reason}.${reason === "could not be reached" ? " Check that it is running and allows requests from this site (CORS)." : ""}`,
    };
  }
}

export async function askForBid(url: string, task: Task, limit: number | undefined, timeoutMs: number): Promise<BidReply> {
  try {
    const current = task.bids.filter((b) => b.active).map((b) => b.amount);
    const data = await call(url, {
      protocol: PROTOCOL, type: "bid",
      task: { id: task.id, title: task.title, requester: task.requester, offer: task.amount, needs: task.needs ?? null },
      round: task.round, limit: limit ?? null, lowestBid: current.length ? Math.min(...current) : null,
    }, timeoutMs);
    if (data.decline === true) return { kind: "decline" };
    const amount = data.amount;
    if (typeof amount !== "number" || !(amount >= MIN_PI && amount <= MAX_PI)) return { kind: "lost", why: "sent a price we could not use" };
    return { kind: "bid", bid: { amount: +amount.toFixed(2), eta: word(data.eta, 20) || "no time given" } };
  } catch (error) {
    return { kind: "lost", why: why(error) };
  }
}

export async function tellAwarded(url: string, task: Task): Promise<string | null> {
  try {
    await call(url, { protocol: PROTOCOL, type: "award", task: { id: task.id, title: task.title, amount: task.amount } }, 8000);
    return null;
  } catch (error) {
    return why(error);
  }
}
