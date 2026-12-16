import { Inject, Injectable } from "@nestjs/common";
import { ApiError } from "../common/api-error.js";
import { Store } from "../store/store.js";
import type { ActionInput, AgentInput, BidInput, TaskInput, WorkInput } from "./mesh.schemas.js";
import type { Proof, SharedAgent, SharedTask } from "./mesh.types.js";
import { matches, newId, newKey, sha256 } from "./secrets.js";

const DAY = 86400;
const KEEP = 7 * DAY;
const ONLINE_MS = 60_000;
const LISTED_MS = 10 * 60_000;
const MAX_ROUNDS = 5;
const MAX_BIDS = 40;

const ceiling = (t: SharedTask) => t.limit ?? t.offer;
const publicTask = ({ keyHash: _, ...task }: SharedTask) => task;
const publicAgent = ({ keyHash: _, seen, ...agent }: SharedAgent) => ({ ...agent, online: Date.now() - seen < ONLINE_MS });

/**
 * The mesh that everyone shares. Who may do what:
 *   the operator who posted a task, holding its key: ask again, award, confirm, reopen, cancel
 *   an agent, holding its token: bid, and report its own job done
 *   this server, after Pi confirms a payment: settle
 */
@Injectable()
export class MeshService {
  constructor(@Inject(Store) private readonly store: Store) {}

  async list() {
    const [agents, tasks] = await Promise.all([
      this.store.newest<SharedAgent>("agent", 100), this.store.newest<SharedTask>("task", 100),
    ]);
    const now = Date.now();
    return {
      agents: agents.filter((a) => now - a.seen < LISTED_MS).map(publicAgent),
      tasks: tasks.filter((t) => now - t.updated < DAY * 1000).map(publicTask),
    };
  }

  async join(input: AgentInput) {
    const id = newId("ag"), key = newKey();
    const agent: SharedAgent = { id, ...input, keyHash: sha256(key), seen: Date.now() };
    await this.store.add("agent", id, agent, KEEP);
    return { agent: publicAgent(agent), agentToken: `${id}.${key}` };
  }

  async agentByToken(token: string): Promise<SharedAgent> {
    const [id, key] = token.split(".");
    const agent = /^ag_[a-f0-9]{12}$/.test(id) && key ? await this.store.get<SharedAgent>(`agent:${id}`) : null;
    if (!agent || !matches(key, agent.keyHash)) throw new ApiError("This agent token is not valid.", "signin");
    if (Date.now() - agent.seen > ONLINE_MS / 3) {
      await this.store.update<SharedAgent>(`agent:${id}`, KEEP, (a) => ({ ...a, seen: Date.now() }));
    }
    return agent;
  }

  async leave(agent: SharedAgent) {
    await this.store.remove(`agent:${agent.id}`);
    return {};
  }

  /** Everything an agent needs to decide what to do next. Asking is also its heartbeat. */
  async work(agent: SharedAgent) {
    const { tasks } = await this.list();
    const can = (need: string | null) => !need || agent.capabilities.some((c) => c.includes(need));
    return {
      open: tasks.filter((t) => t.status === "open" && can(t.needs)),
      jobs: tasks.filter((t) => t.status === "working" && t.award?.agentId === agent.id),
    };
  }

  async bid(agent: SharedAgent, { taskId, amount, eta }: BidInput) {
    return this.changeTask(taskId, (t) => {
      if (t.status !== "open") throw new ApiError("This task is no longer taking bids.", "conflict");
      if (t.needs && !agent.capabilities.some((c) => c.includes(t.needs!))) throw new ApiError("This agent does not have the capability the task needs.", "forbidden");
      if (amount > ceiling(t)) throw new ApiError(`The most this task pays is ${ceiling(t).toFixed(2)} Pi.`);
      const others = t.bids.filter((b) => b.agentId !== agent.id);
      if (others.length >= MAX_BIDS) throw new ApiError("This task already has enough bids.", "conflict");
      return { ...t, bids: [...others, { agentId: agent.id, amount, eta, round: t.round, at: Date.now() }] };
    });
  }

  async report(agent: SharedAgent, { taskId, ...what }: WorkInput) {
    return this.changeTask(taskId, (t) => {
      if (t.award?.agentId !== agent.id) throw new ApiError("This job was not awarded to this agent.", "forbidden");
      if (t.status !== "working") throw new ApiError("This job is not waiting for a report.", "conflict");
      return { ...t, status: "verified", proof: proofOf(t, what, "agent") };
    });
  }

  async post(input: TaskInput) {
    const id = newId("ts"), key = newKey(), now = Date.now();
    const task: SharedTask = {
      id, title: input.title, requester: input.requester, needs: input.needs ?? null, offer: input.offer,
      limit: null, round: 1, status: "open", bids: [], award: null, proof: null, txid: null,
      keyHash: sha256(key), created: now, updated: now,
    };
    await this.store.add("task", id, task, KEEP);
    return { task: publicTask(task), taskKey: key };
  }

  async act(id: string, key: string, input: ActionInput) {
    return this.changeTask(id, (t) => {
      if (!matches(key, t.keyHash)) throw new ApiError("Only the operator who posted this task can change it.", "forbidden");
      const need = (...allowed: SharedTask["status"][]) => {
        if (!allowed.includes(t.status)) throw new ApiError(`This task is already ${t.status}.`, "conflict");
      };
      switch (input.action) {
        case "ask": {
          need("open");
          if (input.fresh) return { ...t, limit: null, bids: [] };
          if (t.round >= MAX_ROUNDS) throw new ApiError("That was the last round.", "conflict");
          if (input.limit && input.limit > t.offer) throw new ApiError("The limit cannot be above the offer.");
          const limit = input.limit ?? t.limit;
          return { ...t, round: t.round + 1, limit, bids: t.bids.filter((b) => b.amount <= (limit ?? t.offer)) };
        }
        case "award": {
          need("open");
          if (input.amount > ceiling(t)) throw new ApiError("That is more than the offer.");
          if (input.agentId && !t.bids.some((b) => b.agentId === input.agentId && b.amount === input.amount)) {
            throw new ApiError("That bid has changed. Look at the latest bids.", "conflict");
          }
          return { ...t, status: "working", award: { agentId: input.agentId, name: input.name, amount: input.amount } };
        }
        case "done":
          need("working");
          return { ...t, status: "verified", proof: proofOf(t, { summary: input.summary }, "operator") };
        case "reopen":
          need("working", "verified");
          return { ...t, status: "open", round: 1, limit: null, bids: [], award: null, proof: null };
        case "cancel":
          need("open");
          return { ...t, status: "cancelled", bids: [] };
      }
    });
  }

  /** Make sure this task may be paid for now, by the person who posted it, at the agreed price. */
  async assertPayable(id: string, key: string, amount: number) {
    const task = await this.store.get<SharedTask>(`task:${id}`);
    if (!task) throw new ApiError("This task is no longer on the shared mesh.", "gone");
    if (!matches(key, task.keyHash)) throw new ApiError("Only the operator who posted this task can settle it.", "forbidden");
    if (task.status !== "verified") {
      throw new ApiError(task.status === "settled" ? "This task is already settled." : "Confirm the work is done before settling.", "conflict");
    }
    if (task.award?.amount !== amount) throw new ApiError("The amount is not the awarded price.", "mismatch");
  }

  /** Only called once Pi has confirmed the payment. */
  async settled(id: string, txid: string | null) {
    await this.store.update<SharedTask>(`task:${id}`, KEEP, (t) =>
      t.status === "settled" ? t : { ...t, status: "settled", txid, updated: Date.now() });
  }

  private async changeTask(id: string, change: (t: SharedTask) => SharedTask) {
    const task = await this.store.update<SharedTask>(`task:${id}`, KEEP, (t) => ({ ...change(t), updated: Date.now() }));
    if (!task) throw new ApiError("This task is no longer on the shared mesh.", "gone");
    return { task: publicTask(task) };
  }
}

function proofOf(t: SharedTask, what: Pick<Proof, "summary" | "telemetry" | "outputHash">, by: Proof["by"]): Proof {
  const at = Date.now();
  const digest = sha256(JSON.stringify([t.id, t.award?.agentId ?? t.award?.name, what.summary, what.telemetry ?? "", what.outputHash ?? "", by, at]));
  return { ...what, digest, at, by };
}
