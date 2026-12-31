import { randomBytes, randomInt, verify } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import type { Request } from "express";
import { ApiError } from "../common/api-error.js";
import { MAX_REDISPATCHES } from "../protocol/sla.js";
import { SpendingCapGuard } from "../protocol/spending-cap.js";
import type { Auto, Cancel } from "../protocol/types.js";
import { Store } from "../store/store.js";
import { AGENT_ID, agentIdFor, awardLines, cancelLines, checkSignature, MAX_SKEW_MS, MeshKey, oldAgentIdFor, publicKeyObject } from "./identity.js";
import type { ActionInput, AgentInput, AnswerInput, AutoInput, BidInput, FailInput, ObservationInput, PlaceInput, SubtaskInput, TaskInput, WorkInput } from "./mesh.schemas.js";
import type { Failure, LearningSample, MeshLedgerEntry, Payout, Proof, Resolution, SharedAgent, SharedObservation, SharedPlace, SharedTask, Signed, Split, TaskStatus } from "./mesh.types.js";
import { bidValue, newProfile, reputationOf, type Profile, type Stats } from "./reputation.js";
import { matches, newId, newKey, sha256 } from "./secrets.js";

const DAY = 86400;
const KEEP = 7 * DAY;
/** Tasks holding money, and the records of who is owed what, are kept far longer. */
const KEEP_MONEY = 90 * DAY;
const KEEP_PROFILE = 365 * DAY;
const ONLINE_MS = 60_000;
const LISTED_MS = 10 * 60_000;
const MAX_ROUNDS = 5;
const MAX_BIDS = 40;
const CLAIM_MS = 15 * 60_000;
const CODE_LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** How long an operator has to dispute reported work before the money goes to the agent's owner. */
export const disputeWindowMs = () => 1000 * (Number(process.env.ESCROW_WINDOW_SECONDS) || DAY);
/** RoboMesh's share of each payout, in hundredths of a percent. 300 is 3%. */
export const feeBps = () => Math.min(2000, Math.max(0, Math.round(Number(process.env.PLATFORM_FEE_BPS ?? 300) || 0)));

const ceiling = (t: SharedTask) => t.limit ?? t.offer;
const round7 = (n: number) => Math.round(n * 1e7) / 1e7;
const ttlOf = (t: SharedTask) => (t.escrow ? KEEP_MONEY : KEEP);
const profileKey = (agentId: string) => `profile:${agentId}`;

/** Share of the owner amount that goes to the physical robot operator. The rest is compute. */
const physicalShare = () => {
  const n = Number(process.env.PHYSICAL_SHARE ?? 0.8);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.8;
};

export function splitOf(amount: number, refund: number, bps = feeBps()): Split {
  const base = round7(Math.max(0, amount - refund));
  const fee = Math.floor(base * bps) / 1e4;
  const owner = round7(base - fee);
  // Micro-Pi units so physical + compute is exactly the owner amount.
  const units = Math.round(owner * 1e7);
  const physicalUnits = Math.round(units * physicalShare());
  return {
    fee: round7(fee), owner, refund: round7(Math.min(refund, amount)), feeBps: bps,
    physical: physicalUnits / 1e7, compute: (units - physicalUnits) / 1e7,
  };
}

/** What anyone may see of automatic picking: not who the operator is. */
const publicAuto = ({ pick, maxMinutes, redispatches, stalled, stopped, waiting }: Auto) => ({ pick, maxMinutes, redispatches, stalled, stopped, waiting });

/** What anyone may see of a task: no key, and not who paid. */
function publicTask({ keyHash: _, escrow, auto, ...task }: SharedTask) {
  return { ...task, auto: auto ? publicAuto(auto) : null, escrow: escrow ? { amount: escrow.amount, txid: escrow.txid, paidAt: escrow.paidAt } : null };
}
type PublicTask = ReturnType<typeof publicTask>;

function publicAgent({ keyHash: _, seen, ...agent }: SharedAgent, profile: Profile | null) {
  return {
    ...agent,
    publicKey: agent.publicKey ?? null,
    online: Date.now() - seen < ONLINE_MS,
    reputation: reputationOf(profile?.stats ?? newProfile(agent.id, null).stats),
    badges: {
      signed: !!agent.publicKey,
      ownerVerified: !!profile?.owner,
      makerVerified: !!profile?.makerVerified,
    },
  };
}

/**
 * The mesh that everyone shares. Who may do what:
 *   the operator who posted a task, holding its key: ask again, award, confirm, reopen, cancel,
 *     and once paid: release the money or dispute the work. Signed in with Pi as well, they can have
 *     RoboMesh pick a robot, which they then approve or refuse
 *   an agent, holding its token (and its key, if it has one): bid, report its own job done,
 *     answer a dispute, and hand out a code that lets its owner claim it
 *   this server, after Pi confirms a payment: hold the money, and pay it out when it is due
 *   an admin: decide a dispute the two sides could not settle, and mark a maker as verified
 */
@Injectable()
export class MeshService {
  readonly key = new MeshKey();

  readonly spending: SpendingCapGuard;

  constructor(@Inject(Store) private readonly store: Store) { this.spending = new SpendingCapGuard(store); }

  async list() {
    const [agents, tasks, ledger, places, observations, learning] = await Promise.all([
      this.store.newest<SharedAgent>("agent", 100), this.store.newest<SharedTask>("task", 100),
      this.store.newest<MeshLedgerEntry>("ledger", 50),
      this.store.newest<SharedPlace>("place", 50),
      this.store.newest<SharedObservation>("observation", 50),
      this.store.newest<LearningSample>("learning", 50),
    ]);
    const now = Date.now();
    const swept = await this.sweep(tasks);
    const listed = agents.filter((a) => now - a.seen < LISTED_MS);
    const profiles = await this.profiles(listed.map((a) => a.id));
    const scores = new Map(listed.map((a) => [a.id, reputationOf(profiles.get(a.id)?.stats ?? newProfile(a.id, null).stats).score]));
    return {
      ledger,
      places,
      observations,
      learning,
      agents: listed.map((a) => publicAgent(a, profiles.get(a.id) ?? null)),
      tasks: swept.filter((t) => now - t.updated < DAY * 1000).map((t) => {
        const bids = t.bids
          .map((b) => ({ ...b, value: +bidValue(b.amount, scores.get(b.agentId) ?? null).toFixed(4) }))
          .sort((a, b) => a.value - b.value);
        return { ...publicTask(t), bids };
      }),
    };
  }

  /** One task, with what only the server may see. */
  task(id: string) { return this.store.get<SharedTask>(`task:${id}`); }

  /** Agents working right now on a part of this task that its agent handed out. */
  async helpersOf(parentId: string): Promise<string[]> {
    return (await this.subtasksOf(parentId)).flatMap((t) => (t.status === "working" && t.award?.agentId ? [t.award.agentId] : []));
  }

  /** Whether something that can move is still working on a part of this task. */
  async hasPhysicalHelpers(parentId: string): Promise<boolean> {
    const ids = await this.helpersOf(parentId);
    const agents = await this.agents(ids);
    return ids.some((id) => canMove(agents.get(id)));
  }

  async agents(ids: string[]) {
    const rows = await this.store.getMany<SharedAgent>(ids.map((id) => `agent:${id}`));
    return new Map(ids.flatMap((id, i) => (rows[i] ? [[id, rows[i]!] as const] : [])));
  }

  async scores(ids: string[]) {
    const profiles = await this.profiles(ids);
    return new Map(ids.map((id) => [id, reputationOf(profiles.get(id)?.stats ?? newProfile(id, null).stats).score]));
  }

  async profile(agentId: string) { return this.store.get<Profile>(profileKey(agentId)); }

  private async profiles(ids: string[]) {
    const rows = await this.store.getMany<Profile>(ids.map(profileKey));
    return new Map(ids.flatMap((id, i) => (rows[i] ? [[id, rows[i]!] as const] : [])));
  }

  private bump(agentId: string | null | undefined, change: (s: Stats) => void) {
    if (!agentId) return Promise.resolve();
    return this.store.upsert<Profile>(profileKey(agentId), KEEP_PROFILE, () => newProfile(agentId, null), (p) => {
      const stats = { ...p.stats };
      change(stats);
      return { ...p, stats };
    }).then(() => undefined);
  }

  /**
   * Check a signed request, and that its signature has not been seen before. The signature is
   * remembered a little longer than it stays fresh, so it can never be used twice.
   */
  async assertSigned(req: Request, publicKey: string): Promise<Signed> {
    const signed = checkSignature(req, publicKey);
    const mark = randomBytes(8).toString("hex");
    if ((await this.store.claim(`nonce:${sha256(signed.sig).slice(0, 32)}`, mark, (2 * MAX_SKEW_MS) / 1000)) !== mark) {
      throw new ApiError("This signed request was already used.", "signin");
    }
    return { publicKey, t: signed.t, sig: signed.sig, body: signed.body };
  }

  async join(input: AgentInput, req: Request) {
    const { publicKey, ...card } = input;
    const key = newKey();
    if (!publicKey) {
      const id = newId("ag");
      const agent: SharedAgent = { id, ...card, publicKey: null, keyHash: sha256(key), seen: Date.now() };
      await this.store.add("agent", id, agent, KEEP);
      return { agent: publicAgent(agent, null), agentToken: `${id}.${key}` };
    }
    // Only the holder of the key can join as it, so its record cannot be taken over.
    await this.assertSigned(req, publicKey);
    const old = oldAgentIdFor(publicKey);
    const id = (await this.profile(old))?.publicKey === publicKey ? old : agentIdFor(publicKey);
    // The id comes from the key, but a record belongs to the key itself. Checked before anything is saved.
    const profile = await this.store.upsert<Profile>(profileKey(id), KEEP_PROFILE, () => newProfile(id, publicKey), (p) => {
      if (p.publicKey !== publicKey) throw new ApiError("That agent id belongs to another key.", "forbidden");
      return p;
    });
    const agent: SharedAgent = { id, ...card, publicKey, keyHash: sha256(key), seen: Date.now() };
    await this.store.add("agent", id, agent, KEEP);
    return { agent: publicAgent(agent, profile), agentToken: `${id}.${key}` };
  }

  async agentByToken(token: string): Promise<SharedAgent> {
    const [id, key] = token.split(".");
    const agent = AGENT_ID.test(id) && key ? await this.store.get<SharedAgent>(`agent:${id}`) : null;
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
    const mine = (t: PublicTask) => t.award?.agentId === agent.id;
    return {
      open: tasks.filter((t) => t.status === "open" && can(t.needs)),
      /** Jobs to do. `escrow` is set once the operator's money is held, so the work will be paid. */
      jobs: tasks.filter((t) => t.status === "working" && mine(t)),
      /** Operators asking for money back. Answer with POST /api/disputes. */
      disputes: tasks.filter((t) => t.status === "disputed" && mine(t) && !t.dispute?.answer),
      /** Jobs this agent was taken off. Stop working on them; the report would be refused. */
      cancelled: tasks.filter((t) => !(t.status === "working" && mine(t))).flatMap((t) => {
        const cancel = t.cancels?.filter((c) => c.agentId === agent.id).at(-1);
        return cancel ? [{ taskId: t.id, title: t.title, at: cancel.at, sig: cancel.sig }] : [];
      }),
      /** Mesh's public key, to check award signatures with */
      meshKey: this.key.publicKey(),
    };
  }

  async bid(agent: SharedAgent, { taskId, amount, eta }: BidInput) {
    let task: SharedTask | null = null;
    const result = await this.changeTask(taskId, (t) => {
      if (t.status !== "open") throw new ApiError("This task is no longer taking bids.", "conflict");
      if (t.needs && !agent.capabilities.some((c) => c.includes(t.needs!))) throw new ApiError("This agent does not have the capability the task needs.", "forbidden");
      if (amount > ceiling(t)) throw new ApiError(`The most this task pays is ${ceiling(t).toFixed(2)} Pi.`);
      const others = t.bids.filter((b) => b.agentId !== agent.id);
      if (others.length >= MAX_BIDS) throw new ApiError("This task already has enough bids.", "conflict");
      return (task = { ...t, bids: [...others, { agentId: agent.id, amount, eta, round: t.round, at: Date.now() }] });
    });
    const t = task as SharedTask | null;
    if (t) {
      await this.bump(agent.id, (s) => {
        s.bids++;
        s.priceRatio += amount / t.offer;
        s.responseMs += Math.max(0, Date.now() - (t.roundAt ?? t.created));
      });
    }
    return { task: result.task };
  }

  async report(agent: SharedAgent, { taskId, ...what }: WorkInput, signed?: Signed) {
    const open = await this.openSubtasks(taskId);
    if (open.length) throw new ApiError(`This task still has ${open.length} open subtask${open.length === 1 ? "" : "s"}. Finish or cancel them first.`, "conflict");
    let counted = false;
    const result = await this.changeTask(taskId, (t) => {
      if (t.award?.agentId !== agent.id) throw new ApiError("This job was not awarded to this agent.", "forbidden");
      // The agent's own report replaces the operator's word, which cannot release money.
      const attested = t.status === "verified" && t.proof?.by === "operator";
      if (t.status !== "working" && !attested) throw new ApiError("This job is not waiting for a report.", "conflict");
      counted = attested;
      return verified(t, proofOf(t, what, "agent", signed));
    });
    if (!counted) await this.bump(agent.id, (s) => { s.completed++; });
    if (result.full.proof?.by === "agent" && result.full.proof.signed) await this.recordSample(result.full);
    return { task: result.task };
  }

  /**
   * The agent could not do the job. Without money held, the task opens again for others; with it,
   * the operator gets all of it back. Either way it counts as a job not finished on the agent's record.
   */
  async fail(agent: SharedAgent, { taskId, reason }: FailInput) {
    // This robot has stopped, but something it hired may still be moving. Then a person decides.
    const human = await this.hasPhysicalHelpers(taskId);
    const result = await this.changeTask(taskId, (t) => {
      if (t.award?.agentId !== agent.id) throw new ApiError("This job was not awarded to this agent.", "forbidden");
      if (t.status !== "working") throw new ApiError("This job is not in progress.", "conflict");
      return handedBack(t, { agentId: agent.id, name: t.award.name, reason, at: Date.now() }, { human });
    });
    await this.afterClose(result.full);
    return { task: result.task };
  }

  /** An agent publishes a named place. Republishing the same name updates it. */
  async publishPlace(agent: SharedAgent, input: PlaceInput) {
    const existing = (await this.store.newest<SharedPlace>("place", 100)).find(
      (p) => p.publishedBy === agent.id && p.name.toLowerCase() === input.name.toLowerCase(),
    );
    const id = existing?.id ?? newId("pl");
    const place: SharedPlace = {
      id, name: input.name, x: +input.x.toFixed(3), y: +input.y.toFixed(3),
      theta: input.theta ?? null, publishedBy: agent.id, at: Date.now(),
    };
    await this.store.add("place", id, place, KEEP);
    return { place };
  }

  /** An agent publishes a short observation. Optionally tied to a place that exists. */
  async publishObservation(agent: SharedAgent, input: ObservationInput) {
    if (input.placeId) {
      const place = await this.store.get<SharedPlace>(`place:${input.placeId}`);
      if (!place) throw new ApiError("That place is not on the shared mesh.", "gone");
    }
    const id = newId("ob");
    const observation: SharedObservation = {
      id, text: input.text, placeId: input.placeId ?? null, publishedBy: agent.id, at: Date.now(),
    };
    await this.store.add("observation", id, observation, KEEP);
    return { observation };
  }

  async post(input: TaskInput) {
    const id = newId("ts"), key = newKey(), now = Date.now();
    const task: SharedTask = {
      id, title: input.title, requester: input.requester, needs: input.needs ?? null, offer: input.offer,
      limit: null, round: 1, roundAt: now, status: "open", bids: [], award: null, proof: null, txid: null,
      escrow: null, releaseAt: null, dispute: null, resolution: null, split: null,
      keyHash: sha256(key), created: now, updated: now,
    };
    await this.store.add("task", id, task, KEEP);
    return { task: publicTask(task), taskKey: key };
  }

  /**
   * An agent that won a task posts a subtask under it. One level only.
   * The subtask offers together cannot exceed what the parent pays.
   * Returns the subtask and its key, once. The agent uses the key to award bids.
   */
  async delegate(agent: SharedAgent, input: SubtaskInput) {
    const parent = await this.store.get<SharedTask>(`task:${input.parentId}`);
    if (!parent) throw new ApiError("That parent task is no longer on the shared mesh.", "gone");
    if (parent.award?.agentId !== agent.id) throw new ApiError("Only the agent that was awarded this task can delegate it.", "forbidden");
    if (parent.status !== "working") throw new ApiError("You can only delegate a task you are currently working on.", "conflict");
    if (parent.parentId) throw new ApiError("A subtask cannot be delegated further.", "conflict");
    const siblings = await this.subtasksOf(parent.id);
    const committed = siblings.filter((s) => s.status !== "cancelled" && s.status !== "refunded").reduce((sum, s) => sum + s.offer, 0);
    const room = parent.award.amount - committed;
    if (input.offer > room + 0.001) throw new ApiError(`Subtask offers cannot add up to more than the parent pays (${parent.award.amount} Pi). ${room.toFixed(2)} Pi left.`, "conflict");
    const id = newId("ts"), key = newKey(), now = Date.now();
    const task: SharedTask = {
      id, title: input.title, requester: agent.name, needs: input.needs ?? null, offer: input.offer,
      limit: null, round: 1, roundAt: now, status: "open", bids: [], award: null, proof: null, txid: null,
      escrow: null, releaseAt: null, dispute: null, resolution: null, split: null,
      parentId: parent.id, delegatedBy: agent.id,
      keyHash: sha256(key), created: now, updated: now,
    };
    await this.store.add("task", id, task, KEEP);
    return { task: publicTask(task), taskKey: key };
  }

  /** The operator, known to Pi, lets RoboMesh pick the robot. They still approve it before it starts. */
  async pickForMe(id: string, uid: string, { key, maxMinutes }: AutoInput) {
    return { task: (await this.changeTask(id, (t) => {
      if (!matches(key, t.keyHash)) throw new ApiError("Only the operator who posted this task can change it.", "forbidden");
      if (t.status !== "open") throw new ApiError(`This task is already ${t.status}.`, "conflict");
      if (t.parentId) throw new ApiError("The agent that posted a subtask chooses who does it.", "conflict");
      if (t.auto && !t.auto.stopped) return { ...t, auto: { ...t.auto, maxMinutes: maxMinutes ?? null } };
      const auto: Auto = {
        operator: sha256(uid), maxMinutes: maxMinutes ?? null, redispatches: 0, skip: t.auto?.skip ?? [], pick: null, spend: null,
        missed: 0, checkedAt: 0, stalled: null, stopped: null, waiting: null,
      };
      return { ...t, auto };
    })).task };
  }

  /** Take a robot that went quiet, or ran late, off its job. Null: it moved on in the meantime. */
  async replace(id: string, awardAt: number | undefined, reason: string) {
    const result = await this.changeTask(id, (t) => {
      if (t.status !== "working" || !t.auto || t.award?.at !== awardAt) throw new ApiError("This job has moved on.", "conflict");
      return this.takenBack(t, reason);
    });
    await this.afterClose(result.full);
    return result.full;
  }
  private takenBack(t: SharedTask, reason: string) {
    const at = Date.now(), agentId = t.award!.agentId!;
    return handedBack(t, { agentId, name: t.award!.name, reason, at }, { cancel: this.cancelFor(t.id, agentId, at) });
  }
  private cancelFor(taskId: string, agentId: string, at: number): Cancel {
    return { agentId, at, sig: this.key.sign(cancelLines(taskId, agentId, at)) };
  }

  /** Post a refunded job again, with the same key, so its operator can still act on it. Safe to repeat. */
  async repost(t: SharedTask) {
    if (!t.repostAs || t.reposted) return;
    const now = Date.now();
    const next: SharedTask = {
      id: t.repostAs, title: t.title, requester: t.requester, needs: t.needs, offer: t.offer,
      limit: null, round: 1, roundAt: now, status: "open", bids: [], award: null, proof: null, txid: null,
      escrow: null, releaseAt: null, dispute: null, resolution: null, split: null, failure: t.failure, auto: t.auto,
      keyHash: t.keyHash, created: now, updated: now,
    };
    await this.store.addOnce("task", next.id, next, KEEP);
    await this.changeTask(t.id, (x) => ({ ...x, reposted: true }));
  }

  /** What a replaced robot handed out goes with it. The next robot decides for itself what to hand out. */
  async cancelOldParts(t: SharedTask) {
    const now = t.status === "working" ? t.award?.agentId : null;
    for (const kid of await this.openSubtasks(t.id)) {
      if (kid.delegatedBy === now) continue;
      await this.changeTask(kid.id, (k) => {
        if (k.status !== "open" && k.status !== "working") return k;
        const cancels = k.award?.agentId ? [...(k.cancels ?? []), this.cancelFor(k.id, k.award.agentId, Date.now())] : k.cancels;
        return k.escrow ? { ...closed(k, k.escrow.amount, "failed"), cancels } : { ...k, status: "cancelled", bids: [], cancels };
      }).then((r) => this.afterClose(r.full));
    }
  }

  async act(id: string, key: string, input: ActionInput) {
    if (input.action === "approve") {
      const agent = (await this.agents([input.agentId])).get(input.agentId);
      if (!agent || Date.now() - agent.seen >= ONLINE_MS) throw new ApiError("That robot is not connected right now. Refuse it to have another picked.", "conflict");
    }
    let before: SharedTask | null = null;
    const result = await this.changeTask(id, (t) => {
      before = t;
      if (!matches(key, t.keyHash)) throw new ApiError("Only the operator who posted this task can change it.", "forbidden");
      const need = (...allowed: TaskStatus[]) => {
        if (!allowed.includes(t.status)) throw new ApiError(`This task is already ${t.status}.`, "conflict");
      };
      switch (input.action) {
        case "ask": {
          need("open");
          if (input.fresh) return { ...unpicked(t), limit: null, bids: [], roundAt: Date.now() };
          if (t.round >= MAX_ROUNDS) throw new ApiError("That was the last round.", "conflict");
          if (input.limit && input.limit > t.offer) throw new ApiError("The limit cannot be above the offer.");
          const limit = input.limit ?? t.limit;
          return { ...unpicked(t), round: t.round + 1, roundAt: Date.now(), limit, bids: t.bids.filter((b) => b.amount <= (limit ?? t.offer)) };
        }
        case "award": {
          need("open");
          if (t.delegatedBy && input.agentId === t.delegatedBy) throw new ApiError("An agent cannot award a subtask to itself.", "conflict");
          if (input.amount > ceiling(t)) throw new ApiError("That is more than the offer.");
          if (input.agentId && !t.bids.some((b) => b.agentId === input.agentId && b.amount === input.amount)) {
            throw new ApiError("That bid has changed. Look at the latest bids.", "conflict");
          }
          // The operator chose, so automatic picking is over for this job.
          return this.awarded({ ...t, auto: null }, input);
        }
        case "approve": {
          need("open");
          const pick = t.auto?.pick;
          if (!pick || pick.until <= Date.now() || pick.agentId !== input.agentId || pick.amount !== input.amount) {
            throw new ApiError("That pick has changed. Look at the latest one.", "conflict");
          }
          return this.awarded({ ...t, auto: { ...t.auto!, pick: null, missed: 0, checkedAt: Date.now(), waiting: null } }, pick);
        }
        case "decline": {
          need("open");
          if (t.auto?.pick?.agentId !== input.agentId) throw new ApiError("That pick has changed. Look at the latest one.", "conflict");
          return { ...t, auto: { ...t.auto, pick: null, spend: null, skip: [...new Set([...t.auto.skip, input.agentId])] } };
        }
        case "manual":
          need("open");
          return { ...t, auto: null };
        case "safe":
          need("working");
          if (!t.auto?.stalled) throw new ApiError("This robot is still on the job.", "conflict");
          return this.takenBack(t, t.auto.stalled.reason === "late" ? "it ran out of time" : "it lost its connection");
        case "done":
          need("working");
          return verified(t, proofOf(t, { summary: input.summary }, "operator"));
        case "reopen":
          need("working", "verified");
          if (t.escrow) throw new ApiError("The money for this task is already held. Dispute the work instead.", "conflict");
          return { ...reopened(t), auto: null };
        case "cancel":
          need("open");
          return { ...unpicked(t), status: "cancelled", bids: [] };
        case "release":
          need("verified", "disputed");
          if (!t.escrow) throw new ApiError("Nothing has been paid for this task yet.", "conflict");
          requireProof(t);
          return closed(t, 0, "operator");
        case "dispute": {
          need("verified");
          if (!t.escrow) throw new ApiError("Nothing has been paid for this task, so there is nothing to dispute.", "conflict");
          if (t.releaseAt && Date.now() >= t.releaseAt) throw new ApiError("The time to dispute this work has passed.", "conflict");
          if (input.refund > t.escrow.amount) throw new ApiError("The refund cannot be more than was paid.");
          return { ...t, status: "disputed", dispute: { reason: input.reason, refund: input.refund, at: Date.now(), answer: null } };
        }
      }
    });
    const was = before as SharedTask | null;
    const agentId = was?.award?.agentId;
    if (input.action === "award" || input.action === "approve") await this.bump(input.agentId, (s) => { s.awarded++; });
    if (input.action === "done") await this.bump(agentId, (s) => { s.completed++; });
    if (input.action === "dispute") await this.bump(agentId, (s) => { s.disputed++; });
    if (input.action === "approve" && result.full.auto?.spend) await this.spending.confirm(result.full.auto.spend).catch(() => undefined);
    if (input.action === "release" || input.action === "safe") await this.afterClose(result.full);
    return { task: result.task };
  }

  private awarded(t: SharedTask, { agentId, name, amount }: { agentId: string | null; name: string; amount: number }): SharedTask {
    const at = Date.now();
    const sig = agentId ? this.key.sign(awardLines(t.id, agentId, amount, at)) : null;
    return { ...t, status: "working", award: { agentId, name, amount, at, sig } };
  }

  /** The agent's side of a dispute. Accepting gives back what was asked; refusing leaves it to RoboMesh. */
  async answer(agent: SharedAgent, { taskId, accept, note }: AnswerInput, signed?: Signed) {
    const result = await this.changeTask(taskId, (t) => {
      if (t.award?.agentId !== agent.id) throw new ApiError("This job was not awarded to this agent.", "forbidden");
      if (t.status !== "disputed" || !t.dispute) throw new ApiError("This task has no open dispute.", "conflict");
      if (t.dispute.answer) throw new ApiError("This dispute was already answered.", "conflict");
      const answer = { text: note ?? (accept ? "Accepted the refund." : "Refused the refund."), at: Date.now(), signed };
      const dispute = { ...t.dispute, answer };
      if (accept && t.escrow && splitOf(t.escrow.amount, t.dispute.refund).owner > 0) requireProof(t);
      return accept ? closed({ ...t, dispute }, t.dispute.refund, "agent") : { ...t, dispute };
    });
    if (accept) await this.afterClose(result.full);
    return { task: result.task };
  }

  /** An admin decides a dispute. */
  async resolve(id: string, refund: number) {
    const result = await this.changeTask(id, (t) => {
      if (t.status !== "disputed" || !t.escrow) throw new ApiError("This task has no open dispute.", "conflict");
      if (refund > t.escrow.amount) throw new ApiError("The refund cannot be more than was paid.");
      if (splitOf(t.escrow.amount, refund).owner > 0) requireProof(t);
      return closed(t, refund, "admin");
    });
    await this.afterClose(result.full);
    return { task: result.task };
  }

  async verifyMaker(agentId: string, verified: boolean) {
    const profile = await this.store.update<Profile>(profileKey(agentId), KEEP_PROFILE, (p) => ({ ...p, makerVerified: verified }));
    if (!profile) throw new ApiError("RoboMesh has no record of this agent.", "gone");
    return { agentId, makerVerified: profile.makerVerified };
  }

  /**
   * A code the agent's owner types into RoboMesh, signed in with Pi, to be paid for its work.
   * The agent asks for it, so whoever controls the agent decides who its owner is.
   */
  async claimCode(agent: SharedAgent) {
    const code = Array.from({ length: 8 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join("").replace(/^(.{4})/, "$1-");
    const until = Date.now() + CLAIM_MS;
    await this.store.upsert<Profile>(profileKey(agent.id), KEEP_PROFILE, () => newProfile(agent.id, agent.publicKey ?? null),
      (p) => ({ ...p, claim: { hash: sha256(code), until } }));
    await this.store.claim(`claimcode:${sha256(code)}`, agent.id, CLAIM_MS / 1000);
    return { code, until };
  }

  async claim(code: string, owner: { uid: string; username: string }) {
    const hash = sha256(code);
    const agentId = await this.store.get<string>(`claimcode:${hash}`);
    const profile = agentId && await this.store.update<Profile>(profileKey(agentId), KEEP_PROFILE, (p) => {
      if (p.claim?.hash !== hash || p.claim.until < Date.now()) throw new ApiError("That claim code is not valid or has expired.", "forbidden");
      return { ...p, owner, claim: null };
    });
    if (!profile) throw new ApiError("That claim code is not valid or has expired.", "forbidden");
    await this.store.remove(`claimcode:${hash}`);
    await this.store.upsert<string[]>(`owned:${sha256(owner.uid)}`, KEEP_PROFILE, () => [], (ids) => [...new Set([...ids, profile.agentId])].slice(-50));
    return { agentId: profile.agentId };
  }

  /** An owner's agents, their records, and what they have been paid. */
  async owned(uid: string) {
    const ids = (await this.store.get<string[]>(`owned:${sha256(uid)}`)) ?? [];
    const profiles = await this.profiles(ids);
    const mine = ids.filter((id) => profiles.get(id)?.owner?.uid === uid);
    const payouts = (await this.store.newest<Payout>("payout", 500)).filter((p) => p.kind === "owner" && p.agentId && mine.includes(p.agentId));
    return {
      agents: mine.map((id) => ({ id, makerVerified: profiles.get(id)!.makerVerified, reputation: reputationOf(profiles.get(id)!.stats) })),
      payouts: payouts.map(({ uid: _, tx: __, ...p }) => p),
    };
  }

  /**
   * Make sure this task may be paid for now, by the person who posted it, at the agreed price. Only a
   * signed report releases money, so nothing is taken for work that can never have one.
   */
  async assertPayable(id: string, key: string, amount: number) {
    const task = await this.store.get<SharedTask>(`task:${id}`);
    if (!task) throw new ApiError("This task is no longer on the shared mesh.", "gone");
    if (!matches(key, task.keyHash)) throw new ApiError("Only the operator who posted this task can settle it.", "forbidden");
    if (task.escrow) throw new ApiError("This task is already paid.", "conflict");
    if (task.status !== "working" && task.status !== "verified") {
      throw new ApiError(task.status === "open" ? "Award the task before paying for it." : `This task is already ${task.status}.`, "conflict");
    }
    if (task.award?.amount !== amount) throw new ApiError("The amount is not the awarded price.", "mismatch");
    const { agentId } = task.award;
    if (!agentId) throw new ApiError("This agent is simulated, so it cannot be paid.", "conflict");
    if (!(await this.profile(agentId))?.publicKey) throw new ApiError("This agent does not sign its reports, so it cannot be paid.", "conflict");
    if (task.status === "verified" && !proofVerified(task)) {
      throw new ApiError("The agent has not sent its own signed report yet, so this cannot be paid.", "conflict");
    }
  }

  /**
   * Only called once Pi has confirmed the payment. What is held is what was paid: it goes to the
   * agent's owner once the work is reported and the dispute window has passed. If the job changed
   * while the payment was open, so that it is no longer the job paid for, all of it is owed back.
   */
  async funded(id: string, amount: number, txid: string | null, uid: string) {
    let returned = false;
    const task = await this.save(id, KEEP_MONEY, (t) => {
      returned = false;
      if (t.escrow) return t;
      const escrow = { amount, txid, paidAt: Date.now(), uid };
      const held: SharedTask = { ...t, escrow, txid, updated: Date.now() };
      if ((t.status === "working" || t.status === "verified") && t.award?.amount === amount) {
        return { ...held, releaseAt: t.status === "verified" ? Date.now() + disputeWindowMs() : null };
      }
      returned = true;
      return closed(held, amount, "changed");
    });
    // Also when asked again, so a refund that could not be recorded the first time is not lost.
    if (task && (returned || task.resolution?.by === "changed")) await this.afterClose(task);
  }

  /**
   * Close what is due: work nobody disputed in time, and disputes the agent left unanswered
   * (silence counts as accepting the refund). Work the agent never signed for is refunded in full,
   * so money cannot be left held for ever. Safe to run as often as anyone likes.
   */
  async sweep(tasks?: SharedTask[]) {
    const all = tasks ?? (await this.store.newest<SharedTask>("task", 1000));
    const now = Date.now(), window = disputeWindowMs();
    return Promise.all(all.map(async (t) => {
      const due = t.escrow && ((t.status === "verified" && t.releaseAt && t.releaseAt <= now)
        || (t.status === "disputed" && t.dispute && !t.dispute.answer && t.dispute.at + window <= now));
      if (!due) return t;
      let closedNow = false;
      const next = await this.save(t.id, ttlOf, (cur) => {
        closedNow = false;
        if (cur.status === "verified" && cur.releaseAt && cur.releaseAt <= now) {
          closedNow = true;
          return proofVerified(cur) ? closed(cur, 0, "timeout") : closed(cur, cur.escrow!.amount, "unproven");
        }
        if (cur.status === "disputed" && cur.dispute && !cur.dispute.answer && cur.dispute.at + window <= now) {
          if (splitOf(cur.escrow!.amount, cur.dispute.refund).owner > 0 && !proofVerified(cur)) return cur;
          closedNow = true;
          return closed(cur, cur.dispute.refund, "timeout");
        }
        return cur;
      }).catch(() => null);
      if (next && closedNow) await this.afterClose(next).catch(() => undefined);
      return next ?? t;
    }));
  }

  /** Once a task is closed: record who is owed what, once, and count it on the agent's record. */
  private async afterClose(t: SharedTask) {
    if (!t.split || !t.escrow || (t.status !== "settled" && t.status !== "refunded")) return;
    const now = Date.now();
    const base = { taskId: t.id, paymentId: null, tx: null, txid: null, note: null, created: now, updated: now };
    // Finished subtasks are paid out of the delegating agent's share, so together they never get
    // more than that share. A refunded parent pays none. Like any job, a subtask needs its agent's
    // signed report. One that was paid for separately has its own money and is left out.
    const kids = t.status === "settled"
      ? (await this.subtasksOf(t.id)).filter((s) => !s.escrow && s.award?.agentId && s.status === "verified" && proofVerified(s))
      : [];
    // Whole units of 0.0000001 Pi, rounded down, so rounding can never add up to more than is held.
    const units = (n: number) => Math.round(n * 1e7);
    const share = units(t.split.owner);
    const agreed = kids.reduce((sum, s) => sum + units(s.award!.amount), 0);
    const scale = agreed > share ? share / agreed : 1;
    let delegated = 0;
    for (const kid of kids) {
      const paid = Math.floor(units(kid.award!.amount) * scale);
      if (paid <= 0) continue;
      delegated += paid;
      const sub: Payout = {
        ...base, id: `po_${kid.id}_owner`, kind: "owner", amount: paid / 1e7, agentId: kid.award!.agentId, uid: null,
        memo: `RoboMesh subtask: ${kid.title}`.slice(0, 60), state: "queued", taskId: kid.id,
      };
      await this.store.addOnce("payout", sub.id, sub, KEEP_PROFILE);
    }
    const owner: Payout = {
      ...base, id: `po_${t.id}_owner`, kind: "owner", amount: Math.max(0, share - delegated) / 1e7, agentId: t.award?.agentId ?? null, uid: null,
      memo: `RoboMesh payout: ${t.title}`.slice(0, 60),
      state: t.award?.agentId ? "queued" : "kept",
      ...(t.award?.agentId ? {} : { note: "The agent was not on the shared mesh, so it has no owner to pay." }),
    };
    const refund: Payout = {
      ...base, id: `po_${t.id}_refund`, kind: "refund", amount: t.split.refund, agentId: null, uid: t.escrow.uid,
      memo: `RoboMesh refund: ${t.title}`.slice(0, 60), state: "queued",
    };
    let first = false;
    if (owner.amount > 0) first = await this.store.addOnce("payout", owner.id, owner, KEEP_PROFILE);
    if (refund.amount > 0) first = (await this.store.addOnce("payout", refund.id, refund, KEEP_PROFILE)) || first;
    await this.store.addOnce("ledger", `le_${t.id}`, ledgerEntry(t, now, await this.computeNode(t.award?.agentId ?? null)), KEEP_MONEY);
    if (first) {
      await this.bump(t.award?.agentId, (s) => {
        if (owner.amount > 0) { s.settled++; s.earned += owner.amount; }
        if (refund.amount > 0) s.refunded++;
      });
    }
  }

  /** The compute recipient: the most recently seen agent with capability "compute", other than the robot. */
  private async computeNode(excludeId: string | null): Promise<SharedAgent | null> {
    const agents = await this.store.newest<SharedAgent>("agent", 100);
    const nodes = agents.filter((a) => a.id !== excludeId && a.capabilities.some((c) => c.toLowerCase() === "compute"));
    nodes.sort((a, b) => b.seen - a.seen);
    return nodes[0] ?? null;
  }

  /** A signed agent report becomes a training sample. Idempotent per task. */
  private async recordSample(t: SharedTask) {
    const proof = t.proof;
    if (!proof || proof.by !== "agent" || !t.award?.agentId) return;
    const sample: LearningSample = {
      id: `ls_${t.id}`, taskId: t.id, title: t.title, needs: t.needs, agentId: t.award.agentId,
      summary: proof.summary, telemetry: proof.telemetry, outputHash: proof.outputHash,
      digest: proof.digest, at: proof.at,
    };
    await this.store.addOnce("learning", sample.id, sample, KEEP);
  }

  private async subtasksOf(parentId: string): Promise<SharedTask[]> {
    const tasks = await this.store.newest<SharedTask>("task", 100);
    return tasks.filter((t) => t.parentId === parentId);
  }

  private async openSubtasks(parentId: string): Promise<SharedTask[]> {
    const kids = await this.subtasksOf(parentId);
    return kids.filter((t) => t.status === "open" || t.status === "working");
  }

  /** Every change to a task goes through here, so money set aside for it is freed when it no longer applies. */
  private async save(id: string, ttl: number | ((t: SharedTask) => number), change: (t: SharedTask) => SharedTask) {
    let before = null as SharedTask | null;
    const task = await this.store.update<SharedTask>(`task:${id}`, ttl, (t) => { before = t; return change(t); });
    const spend = before?.auto?.spend;
    // If this fails the money stays counted until it ages out: stricter, never looser.
    if (task && spend && task.auto?.spend?.id !== spend.id) await this.spending.release(spend).catch(() => undefined);
    return task;
  }

  async changeTask(id: string, change: (t: SharedTask) => SharedTask) {
    const task = await this.save(id, ttlOf, (t) => ({ ...change(t), updated: Date.now() }));
    if (!task) throw new ApiError("This task is no longer on the shared mesh.", "gone");
    return { task: publicTask(task), full: task };
  }
}

/** Anything not known to be software or a simulation may be a machine that moves. */
export const canMove = (agent: SharedAgent | undefined) => agent?.kind !== "software" && agent?.kind !== "simulator";

const unpicked = (t: SharedTask): SharedTask => (t.auto ? { ...t, auto: { ...t.auto, pick: null, spend: null } } : t);
const reopened = (t: SharedTask): SharedTask =>
  ({ ...t, status: "open", round: 1, roundAt: Date.now(), limit: null, bids: [], award: null, proof: null, releaseAt: null });

/**
 * A job whose robot is off it. Without money held it opens again for others; with it, the operator gets
 * all of it back. With automatic picking another robot is found, twice at most: then a person decides.
 */
function handedBack(t: SharedTask, failure: Failure, { human = false, cancel }: { human?: boolean; cancel?: Cancel } = {}): SharedTask {
  const base: SharedTask = { ...t, failure, ...(cancel ? { cancels: [...(t.cancels ?? []), cancel] } : {}) };
  if (t.auto) {
    const stop = human || t.auto.redispatches >= MAX_REDISPATCHES;
    base.auto = {
      ...t.auto, redispatches: t.auto.redispatches + (stop ? 0 : 1), skip: [...new Set([...t.auto.skip, failure.agentId])],
      pick: null, spend: null, missed: 0, checkedAt: 0, stalled: null, stopped: stop ? "human" : null, waiting: null,
    };
    if (t.escrow && !stop) base.repostAs = `ts_${sha256(`${t.id} again`).slice(0, 12)}`;
  }
  return t.escrow ? closed(base, t.escrow.amount, "failed") : reopened(base);
}

/** Work reported done. If the money is already held, the dispute window starts now. */
function verified(t: SharedTask, proof: Proof): SharedTask {
  return { ...t, status: "verified", proof, releaseAt: t.escrow ? Date.now() + disputeWindowMs() : null };
}

function ledgerEntry(t: SharedTask, at: number, node: SharedAgent | null): MeshLedgerEntry {
  const name = t.award?.name || "Agent";
  const split = t.split!;
  return {
    id: `le_${t.id}`,
    text: t.status === "refunded" ? `${name} refunded “${t.title}”` : `${name} settled “${t.title}”`,
    pi: t.escrow!.amount, at, taskId: t.id,
    ...(t.escrow!.txid ? { txid: t.escrow!.txid } : {}),
    splits: [
      { role: "physical", label: name, pi: split.physical, ...(t.award?.agentId ? { agentId: t.award.agentId } : {}) },
      { role: "compute", label: node?.name ?? "Pi Node compute", pi: split.compute, ...(node ? { agentId: node.id } : {}) },
      ...(split.fee > 0 ? [{ role: "fee" as const, label: "RoboMesh", pi: split.fee }] : []),
      ...(split.refund > 0 ? [{ role: "refund" as const, label: "Operator", pi: split.refund }] : []),
    ],
  };
}

function closed(t: SharedTask, refund: number, by: Resolution["by"]): SharedTask {
  const split = splitOf(t.escrow!.amount, refund);
  return {
    // Money that all went back was not spent.
    ...(split.owner > 0 || split.fee > 0 ? t : unpicked(t)), status: split.owner > 0 || split.fee > 0 ? "settled" : "refunded", split,
    resolution: { refund: split.refund, by, at: Date.now() }, releaseAt: null,
  };
}

function proofOf(t: SharedTask, what: Pick<Proof, "summary" | "telemetry" | "outputHash">, by: Proof["by"], signed?: Signed): Proof {
  const at = Date.now();
  const digest = sha256(JSON.stringify([t.id, t.award?.agentId ?? t.award?.name, what.summary, what.telemetry ?? "", what.outputHash ?? "", by, at]));
  return { ...what, digest, at, by, ...(signed ? { signed, signatureVerified: true } : {}) };
}

/** A report the awarded agent signed. Re-checked, so a stored proof cannot be edited into a payout. */
function proofVerified(t: SharedTask): boolean {
  const signed = t.proof?.signed;
  if (t.proof?.by !== "agent" || !signed) return false;
  const message = ["robomesh/1", "POST", "/api/work", String(signed.t), sha256(signed.body)].join("\n");
  try {
    return verify(null, Buffer.from(message), publicKeyObject(signed.publicKey), Buffer.from(signed.sig, "base64url"));
  } catch {
    return false;
  }
}

function requireProof(t: SharedTask) {
  if (!proofVerified(t)) throw new ApiError("This work has no verified signed report, so it cannot be settled.", "conflict");
}
