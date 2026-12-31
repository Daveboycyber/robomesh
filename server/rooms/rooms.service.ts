import { randomBytes, verify } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import { ApiError } from "../common/api-error.js";
import { publicKeyObject } from "../mesh/identity.js";
import { MeshService } from "../mesh/mesh.service.js";
import type { SharedAgent, SharedTask } from "../mesh/mesh.types.js";
import { matches } from "../mesh/secrets.js";
import { Store } from "../store/store.js";
import { PASS_MS, Relay } from "./relay.js";
import type { MemberInput, OperatorInput, ProgressInput, ReceiptInput, RobotInput } from "./rooms.schemas.js";
import type { RoomMember, RoomRecord } from "./rooms.types.js";

const KEEP = 30 * 86400;
const MAX_HELPERS = 10;
/** An operator who was away when the job ended has this long to collect the last messages. */
const COLLECT_MS = 24 * 3_600_000;
const roomMs = () => 3_600_000 * Math.min(168, Math.max(1, Number(process.env.ROOM_HOURS) || 48));
const keyOf = (taskId: string) => `room:${taskId}`;

/** What an operator, or a robot, may know about a room. */
const publicRoom = (r: RoomRecord) => ({
  id: r.id, taskId: r.taskId, until: r.until, epoch: r.epoch, operatorKey: r.operatorKey,
  members: r.members.map(({ keyPackage: _, ...m }) => m), receipts: r.receipts,
});

/**
 * Encrypted job rooms. This decides who may come in, signs their badges and hands out relay passes.
 * The operator's device creates the room and holds the only key that can change its members, so
 * nothing here can read a message. Whether a room is open follows from the job: it is open while
 * the job is being worked on, and until its time runs out.
 */
@Injectable()
export class RoomsService {
  constructor(
    @Inject(Store) private readonly store: Store,
    @Inject(MeshService) private readonly mesh: MeshService,
    @Inject(Relay) private readonly relay: Relay,
  ) {}

  /** Badges need the mesh key, so there are no rooms without one. */
  get ready(): boolean { return this.relay.ready && this.mesh.key.publicKey() !== null; }
  private assertReady() {
    if (!this.ready) throw new ApiError("Encrypted rooms are not set up on this server yet.", "config");
  }

  /** `waits`: for the operator, a job that is open again may be given to another robot soon, so ask again. */
  private async taskFor(taskId: string, waits = false): Promise<SharedTask> {
    this.assertReady();
    const task = await this.mesh.task(taskId);
    if (!task) throw new ApiError("This job is no longer on the shared mesh.", "gone");
    if (!task.award) throw new ApiError("The room opens when the job is awarded.", "conflict", waits && task.status === "open");
    return task;
  }
  private async operatorTask(taskId: string, taskKey: string) {
    const task = await this.taskFor(taskId, true);
    if (!matches(taskKey, task.keyHash)) throw new ApiError("Only the operator who posted this job can do that.", "forbidden");
    return task;
  }
  private read(taskId: string) { return this.store.get<RoomRecord>(keyOf(taskId)); }
  private async change(taskId: string, change: (r: RoomRecord) => RoomRecord): Promise<RoomRecord> {
    const room = await this.store.update<RoomRecord>(keyOf(taskId), KEEP, change);
    if (!room) throw new ApiError("The operator has not opened the room yet.", "conflict", true);
    return room;
  }

  private badge(room: RoomRecord, role: "operator" | "hired" | "helper", id: string, name: string, key: string) {
    const joinBy = Math.min(Date.now() + PASS_MS, room.until);
    const sig = this.mesh.key.sign(["robomesh/1 badge", room.id, role, id, name, key, joinBy, room.until]);
    return { room: room.id, role, id, name, key, joinBy, until: room.until, sig };
  }
  private async withStream(room: RoomRecord): Promise<RoomRecord> {
    if (room.stream) return room;
    await this.relay.open(room.id, room.until);
    return this.change(room.taskId, (r) => (r.id === room.id ? { ...r, stream: true } : r));
  }

  /** The operator's device opens the room, comes back to it, or asks how it stands. */
  async operator(taskId: string, taskKey: string, input: OperatorInput) {
    const task = await this.operatorTask(taskId, taskKey);
    const working = task.status === "working", award = task.award!;
    const awardAt = award.at ?? task.created;
    let room = await this.read(taskId);
    const old = room;
    const stale = !room || room.awardAt !== awardAt || room.operatorKey !== input.publicKey || !!input.fresh;
    if (stale) {
      if (!working) throw new ApiError("This job is over, so its room is closed.", "conflict");
      if (!award.agentId || !(await this.mesh.profile(award.agentId))?.publicKey) {
        throw new ApiError("This robot has no signing key, so it cannot use an encrypted room.", "conflict");
      }
      const now = Date.now();
      // A room's life is counted from the award, so starting it again does not make it last longer.
      const next: RoomRecord = {
        id: `rm_${randomBytes(12).toString("hex")}`, taskId, awardAt, until: awardAt + roomMs(),
        operatorKey: input.publicKey, operatorName: task.requester, members: [], epoch: 0, receipts: [], stream: false, created: now,
      };
      if (next.until <= now) throw new ApiError("The time for this room has run out.", "conflict");
      room = await this.store.upsert<RoomRecord>(keyOf(taskId), KEEP, () => next, () => next);
      await this.store.add("roomlist", taskId, { taskId, id: room.id }, KEEP);
      if (old?.stream) await this.relay.remove(old.id).catch(() => undefined);
    }
    room = await this.withoutFinishedHelpers(room!);
    if (Date.now() >= room.until) throw new ApiError("The time for this room has run out.", "conflict");
    const status = {
      open: working, isNew: stale, room: publicRoom(room), disputeKey: process.env.DISPUTE_PUBLIC_KEY?.trim() || null,
      /** Only the operator's device needs these, to let robots in */
      keyPackages: Object.fromEntries(room.members.flatMap((m) => (m.keyPackage && m.state !== "refused" && m.state !== "out" ? [[m.id, m.keyPackage]] : []))),
      meshKey: this.mesh.key.publicKey(), badge: this.badge(room, "operator", "operator", room.operatorName, room.operatorKey),
    };
    if (!input.natsKey || (!working && !room.stream)) return { ...status, relay: null };
    room = await this.withStream(room);
    return { ...status, relay: await this.relay.pass(room.id, "operator", input.natsKey, room.until, working) };
  }

  /** A robot on the job asks to come in. The first call gets its badge; it asks again with its key package. */
  async robot(taskId: string, agent: SharedAgent, input: RobotInput) {
    const task = await this.taskFor(taskId);
    if (!agent.publicKey) throw new ApiError("Only robots that sign their requests can use an encrypted room.", "forbidden");
    if (task.status !== "working") throw new ApiError("This job is over, so its room is closed.", "conflict");
    const hired = task.award!.agentId === agent.id;
    if (!hired && !(await this.mesh.helpersOf(taskId)).includes(agent.id)) {
      throw new ApiError("This robot is not on this job.", "forbidden");
    }
    const awardAt = task.award!.at ?? task.created;
    let room = await this.change(taskId, (r) => {
      if (r.awardAt !== awardAt) throw new ApiError("The operator has not opened the room yet.", "conflict", true);
      const known = r.members.find((m) => m.id === agent.id);
      if (!known && r.members.length > MAX_HELPERS) throw new ApiError("This room is full.", "conflict");
      const back = known?.state === "out"; // hired again for another part: ask again
      const member: RoomMember = {
        id: agent.id, name: agent.name, role: hired ? "hired" : "helper", key: agent.publicKey!,
        keyPackage: input.keyPackage ?? known?.keyPackage ?? null,
        state: known && !back ? known.state : hired ? "in" : "waiting", at: known?.at ?? Date.now(),
      };
      return { ...r, members: [...r.members.filter((m) => m.id !== agent.id), member] };
    });
    const me = room.members.find((m) => m.id === agent.id)!;
    if (Date.now() >= room.until) throw new ApiError("The time for this room has run out.", "conflict");
    const status = {
      open: true, state: me.state, room: publicRoom(room), meshKey: this.mesh.key.publicKey(),
      badge: me.state === "refused" ? null : this.badge(room, me.role, me.id, me.name, me.key),
    };
    if (me.state !== "in") return { ...status, relay: null };
    room = await this.withStream(room);
    return { ...status, relay: await this.relay.pass(room.id, me.id, input.natsKey, room.until, true) };
  }

  /** The operator's decision about a helper. */
  async member(taskId: string, taskKey: string, { agentId, action }: MemberInput) {
    await this.operatorTask(taskId, taskKey);
    const room = await this.change(taskId, (r) => {
      const member = r.members.find((m) => m.id === agentId);
      if (!member) throw new ApiError("That robot has not asked to join.", "conflict");
      if (member.role === "hired") throw new ApiError("The hired robot is always in the room. Reopen the job to choose another.", "conflict");
      const state = action === "accept" ? "in" as const : "refused" as const;
      return { ...r, members: r.members.map((m) => (m === member ? { ...m, state } : m)) };
    });
    return { room: publicRoom(room) };
  }

  /** The operator's device reports the version of the keys, or that it is finished with the room. */
  async progress(taskId: string, taskKey: string, { epoch, finished }: ProgressInput) {
    const task = await this.operatorTask(taskId, taskKey);
    let room = await this.read(taskId);
    if (!room) return {};
    if (epoch !== undefined) room = await this.change(taskId, (r) => ({ ...r, epoch: Math.max(r.epoch, epoch) }));
    if (finished && task.status !== "working") await this.drop(room);
    return {};
  }

  /** A member's signed receipt. Taken after the job too: that is when most are written. */
  async receipt(taskId: string, input: ReceiptInput) {
    const text = ["robomesh/1 receipt", input.room, input.key, input.count, input.head, input.at].join("\n");
    const good = verify(null, Buffer.from(text), publicKeyObject(input.key), Buffer.from(input.sig, "base64url"));
    if (!good) throw new ApiError("The receipt is not signed by that key.", "forbidden");
    await this.change(taskId, (r) => {
      if (r.id !== input.room) throw new ApiError("The receipt is for another room.", "conflict");
      if (r.operatorKey !== input.key && !r.members.some((m) => m.key === input.key)) throw new ApiError("That key is not in this room.", "forbidden");
      const before = r.receipts.find((x) => x.key === input.key);
      // Never goes backwards, so a member cannot take back what it said it saw.
      if (before && before.count >= input.count) return r;
      return { ...r, receipts: [...r.receipts.filter((x) => x !== before), input] };
    });
    return {};
  }

  /** Delete what the relay still holds for jobs that ended. It would do so itself, later. */
  async sweep(): Promise<void> {
    if (!this.ready) return;
    for (const { taskId } of await this.store.newest<{ taskId: string }>("roomlist", 500)) {
      const room = await this.read(taskId);
      if (!room?.stream) continue;
      const task = await this.mesh.task(taskId);
      const over = !task || (task.status !== "working" && task.updated + COLLECT_MS < Date.now()) || room.until < Date.now();
      if (over) await this.drop(room).catch(() => undefined);
    }
  }

  /** The robot was replaced: close the room it was in. The next one opens with new keys and a new pairing. */
  async endOld(taskId: string, awardAt: number | null): Promise<void> {
    if (!this.ready) return;
    const room = await this.read(taskId);
    if (room && room.awardAt !== awardAt) await this.drop(room);
  }

  private async drop(room: RoomRecord) {
    if (!room.stream) return;
    await this.relay.remove(room.id);
    await this.change(room.taskId, (r) => (r.id === room.id ? { ...r, stream: false } : r));
  }
  /** A helper leaves the room when its part of the job is over. The operator's device then changes the keys. */
  private async withoutFinishedHelpers(room: RoomRecord): Promise<RoomRecord> {
    const inside = room.members.filter((m) => m.role === "helper" && (m.state === "in" || m.state === "waiting"));
    if (!inside.length) return room;
    const active = await this.mesh.helpersOf(room.taskId);
    const gone = inside.filter((m) => !active.includes(m.id)).map((m) => m.id);
    if (!gone.length) return room;
    return this.change(room.taskId, (r) => ({ ...r, members: r.members.map((m) => (gone.includes(m.id) ? { ...m, state: "out" as const } : m)) }));
  }
}
