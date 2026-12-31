import { Inject, Injectable, Logger } from "@nestjs/common";
import { canMove, MeshService } from "../mesh/mesh.service.js";
import type { SharedTask } from "../mesh/mesh.types.js";
import { RoomsService } from "../rooms/rooms.service.js";
import { Store } from "../store/store.js";
import { BIDDING_MS, rank } from "./pick.js";
import { PriceEngine } from "./price.js";
import { judge } from "./sla.js";
import { DEFAULT_SPENDING_CAPS } from "./spending-cap.js";
import type { Auto } from "./types.js";

/** An operator who does not answer in this long gets the money and the robot freed again. */
export const APPROVE_MS = 15 * 60_000;

/** Off until the team turns it on, and the worker that keeps time is running. */
const switchedOn = () => process.env.AUTO_PICK?.trim() === "true";

/**
 * Picks robots within the limits and watches over the jobs they get. It only decides who has a job and
 * where the money is: it never reads an encrypted room, and never steers or stops a robot. A robot told
 * that a job is no longer its own decides itself how to stop safely.
 */
@Injectable()
export class ProtocolService {
  private readonly log = new Logger("Protocol");

  constructor(
    @Inject(Store) private readonly store: Store,
    @Inject(MeshService) private readonly mesh: MeshService,
    @Inject(RoomsService) private readonly rooms: RoomsService,
    @Inject(PriceEngine) private readonly prices: PriceEngine,
  ) {}

  /** The price is only fresh while the worker runs, so `ready` also says that somebody is keeping time. */
  async status() {
    const price = switchedOn() && this.store.ready ? await this.prices.current().catch(() => null) : null;
    return { ready: !!price, limits: DEFAULT_SPENDING_CAPS, price };
  }

  /** One round of checks, about every 30 seconds. Safe to run late, twice, or at the same time. */
  async tick() {
    if (!switchedOn() || !this.store.ready) return { on: false };
    const price = await this.prices.refresh().catch(() => null);
    const tasks = await this.store.newest<SharedTask>("task", 1000);
    const busy = new Set(tasks.flatMap((t) => (t.status === "working" ? t.award?.agentId ?? [] : t.status === "open" ? t.auto?.pick?.agentId ?? [] : [])));
    let failed = 0;
    // One after another, so a robot picked for one job is not picked for the next as well.
    for (const t of tasks.filter((t) => t.auto).reverse()) {
      await this.look(t, busy, price?.usd ?? null).catch((error: unknown) => {
        failed++;
        this.log.warn(`${t.id}: ${error instanceof Error ? error.message : "failed"}`);
      });
    }
    return { on: true, priced: !!price, failed };
  }

  private async look(t: SharedTask, busy: Set<string>, rate: number | null): Promise<void> {
    const auto = t.auto!;
    if (t.status === "working") {
      const after = await this.watch(t);
      return after ? this.look(after, busy, rate) : undefined;
    }
    if (t.repostAs && !t.reposted) {
      await this.tidy(t);
      return this.mesh.repost(t);
    }
    if (t.status !== "open") return;
    if (t.failure) await this.tidy(t);
    if (auto.stopped) return;
    if (auto.pick) {
      if (auto.pick.until <= Date.now()) await this.giveUp(t);
      return;
    }
    if (Date.now() - (t.roundAt ?? t.created) >= BIDDING_MS) await this.pick(t, busy, rate);
  }

  /** The old robot loses its room, and the parts it handed out are called off. */
  private async tidy(t: SharedTask) {
    await this.mesh.cancelOldParts(t);
    await this.rooms.endOld(t.id, t.status === "working" ? t.award?.at ?? null : null);
  }

  /** Change the automatic side of a job, if it is still where it was when we looked. */
  private change(t: SharedTask, change: (auto: Auto) => Auto) {
    return this.mesh.changeTask(t.id, (now) => {
      const same = now.auto && now.status === t.status && now.award?.at === t.award?.at && now.auto.pick?.at === t.auto!.pick?.at && now.round === t.round;
      if (!same) throw new Moved();
      return { ...now, auto: change(now.auto!) };
    }).then(() => true, (error: unknown) => {
      if (error instanceof Moved) return false;
      throw error;
    });
  }
  private giveUp(t: SharedTask) {
    return this.change(t, (a) => ({ ...a, pick: null, spend: null, stopped: "no-answer" }));
  }

  private async pick(t: SharedTask, busy: Set<string>, rate: number | null) {
    let waiting: string | null = null;
    if (rate === null) waiting = "There is no trusted Pi price right now, so the dollar limits cannot be checked";
    else {
      const ids = t.bids.map((b) => b.agentId);
      const now = Date.now();
      for (const c of rank(t, await this.mesh.agents(ids), await this.mesh.scores(ids), busy, now)) {
        const usd = c.amount * rate;
        const checked = await this.mesh.spending.reserve(t.auto!.operator, c.agentId, usd, now);
        if (!checked.allowed) { waiting ??= checked.reason; continue; }
        const { spend } = checked;
        let kept = false;
        try {
          kept = await this.change(t, (a) => ({ ...a, pick: { ...c, usd: +usd.toFixed(2), at: now, until: now + APPROVE_MS }, spend, waiting: null }));
        } finally {
          if (!kept) await this.mesh.spending.release(spend).catch(() => undefined);
        }
        if (kept) busy.add(c.agentId);
        return;
      }
    }
    if (waiting !== t.auto!.waiting) await this.change(t, (a) => ({ ...a, waiting }));
  }

  /** Is the robot still there, and in time? Returns the job if its robot was just replaced. */
  private async watch(t: SharedTask): Promise<SharedTask | null> {
    const auto = t.auto!, { agentId, at = t.created } = t.award!;
    if (!agentId) return null;
    if (auto.redispatches) await this.tidy(t);
    const agent = (await this.mesh.agents([agentId])).get(agentId);
    const { verdict, missed, checkedAt } = judge({
      seen: Math.max(agent?.seen ?? 0, at), missed: auto.missed, checkedAt: Math.max(auto.checkedAt, at),
      deadline: auto.maxMinutes === null ? null : at + auto.maxMinutes * 60_000,
    }, Date.now());
    if (verdict === "offline" || verdict === "late") {
      if (auto.stalled) return null;
      if (!canMove(agent) && !(await this.mesh.hasPhysicalHelpers(t.id))) {
        return this.mesh.replace(t.id, t.award!.at, verdict === "late" ? "it ran out of time" : "it lost its connection");
      }
      // It may still be moving where nobody can reach it. It gives the job back, or the operator says it is safe.
      await this.change(t, (a) => ({ ...a, missed, checkedAt, stalled: { reason: verdict, at: Date.now() } }));
      return null;
    }
    const stalled = verdict === "ok" ? null : auto.stalled; // it is back, and still has the job
    if (missed !== auto.missed || stalled !== auto.stalled) await this.change(t, (a) => ({ ...a, missed, checkedAt, stalled }));
    return null;
  }
}

/** The job changed while we were looking at it. The next round sees it as it is. */
class Moved extends Error {}
