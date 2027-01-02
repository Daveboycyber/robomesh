/**
 * The operator's side of encrypted job rooms, in this browser. App.tsx says which jobs should have
 * one; a room stays connected while its job is on, so robots are let in and messages arrive whether
 * or not the job is open on screen. Loaded only once there is such a job: it brings the Rust code.
 *
 * The identity key, the rooms' keys and their messages are in this browser's IndexedDB and nowhere
 * else. Clearing the site's data loses them: the next visit then starts the room again.
 */
import init, { publicKey, Room } from "../../comms/pkg/room.js";
import { RoomLink, type LinkStatus, type RoomAnswer, type RoomKind, type RoomMessage, type RoomView } from "../../comms/client/link.mjs";
import { request } from "./settle";
import { isSimRoom, simRoomOf } from "./simRoom"; // sim-room
import type { Task } from "@/types";

export interface RoomState {
  status: LinkStatus | "elsewhere";
  problem: string | null;
  view: RoomView | null;
  server: RoomAnswer | null;
  /** Who each key belongs to, for messages. Kept, as a closed room no longer lists its members */
  names: Record<string, string>;
  /** The dispute reviewer's public key, if this server has one */
  reviewer: string | null;
  /** The last thing that went wrong or was refused, in words */
  trouble: string | null;
  /** sim-room: acted out, with the codes the robots would show on their screens */
  simulated?: boolean;
  simCodes?: Record<string, string>;
}
/** What the screens use of a room. */
export type RoomLike = Pick<OperatorRoom, "subscribe" | "read" | "say" | "pair" | "decide" | "bundle">;
type Shared = NonNullable<Task["shared"]>;

// ── storage ──────────────────────────────────────────────────────────────────────────────────────
let opened: Promise<IDBDatabase> | null = null;
const database = () => (opened ??= new Promise((done, fail) => {
  const ask = indexedDB.open("robomesh-rooms", 1);
  ask.onupgradeneeded = () => ask.result.createObjectStore("kept");
  ask.onsuccess = () => done(ask.result);
  ask.onerror = () => { opened = null; fail(new Error("This browser does not let RoboMesh keep keys. A private window can cause that.")); };
}));
async function kept<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await database();
  return new Promise((done, fail) => {
    const change = db.transaction("kept", mode, { durability: "strict" });
    const ask = run(change.objectStore("kept"));
    change.oncomplete = () => done(ask.result as T);
    change.onabort = change.onerror = () => fail(new Error("This browser could not save the room."));
  });
}
const load = <T,>(key: string) => kept<T | undefined>("readonly", (s) => s.get(key));
const save = (key: string, value: unknown) => kept<void>("readwrite", (s) => s.put(value, key));
const remove = (key: string) => kept<void>("readwrite", (s) => s.delete(key));

/** Robots that may share private data in later jobs without a new code */
export const pairedCount = async () => (await load<string[]>("paired"))?.length ?? 0;
export const forgetPaired = () => remove("paired");

/** Keeps the first of two tabs' keys, so both end up with the same one. */
async function identity(): Promise<Uint8Array> {
  const fresh = crypto.getRandomValues(new Uint8Array(32));
  await kept("readwrite", (s) => {
    const ask = s.get("identity");
    ask.onsuccess = () => { if (!ask.result) s.put(fresh, "identity"); };
    return ask;
  });
  return (await load<Uint8Array>("identity"))!;
}

// ── rooms ────────────────────────────────────────────────────────────────────────────────────────
async function api<T extends { ok: true }>(shared: Shared, path: string, body: object): Promise<T> {
  const answer = await request<T>(`/api/rooms/${encodeURIComponent(shared.id)}/${path}`, body, 10_000, shared.key);
  if (!answer.ok) throw Object.assign(new Error(answer.error), { code: answer.code, retry: answer.retry });
  return answer;
}

export class OperatorRoom {
  state: RoomState = { status: "connecting", problem: null, view: null, server: null, names: {}, reviewer: null, trouble: null };
  private link: RoomLink | null = null;
  /** A room that is over, read back from storage */
  private old: Room | null = null;
  private listeners = new Set<() => void>();
  private leaving = new AbortController();
  private free: () => void = () => {};

  constructor(private readonly shared: Shared, working: boolean) {
    void this.open(working).catch((error: Error) => this.set({ status: "offline", problem: error.message }));
  }
  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  read = () => this.state;
  private set(change: Partial<RoomState>) {
    this.state = { ...this.state, ...change };
    for (const f of this.listeners) f();
  }

  private async open(working: boolean) {
    await init();
    const seed = await identity(), key = `room:${this.shared.id}`;
    if (!working) {
      // Over and collected: just show what is kept here.
      const saved = await load<Uint8Array>(key);
      const old = saved ? Room.restore(saved, seed) : null;
      const view = old && (JSON.parse(old.view()) as RoomView);
      if (!view) return this.set({ status: "closed", problem: "There are no messages for this job in this browser." });
      if (view.closed) {
        this.old = old;
        return this.set({ status: "closed", problem: view.closed, view, names: (await load<Record<string, string>>(`names:${this.shared.id}`)) ?? {},
          reviewer: (await load<string>(`reviewer:${this.shared.id}`)) ?? null });
      }
    }
    // Two tabs using one room's keys would break it, so the second one waits for the first.
    if (navigator.locks) {
      const waiting = setTimeout(() => this.set({ status: "elsewhere" }), 400);
      await new Promise<void>((mine, fail) => {
        navigator.locks.request(`robomesh-room-${this.shared.id}`, { signal: this.leaving.signal }, () => new Promise<void>((free) => { this.free = free; mine(); })).catch(fail);
      }).finally(() => clearTimeout(waiting));
      if (this.leaving.signal.aborted) return this.free();
      this.set({ status: "connecting" });
    }
    const mine = publicKey(seed);
    const link: RoomLink = new RoomLink({
      Room, side: "operator", identity: seed,
      api: {
        ask: (input) => api(this.shared, "operator", { publicKey: mine, ...input }),
        progress: (input) => api(this.shared, "progress", input),
        receipt: (receipt) => api(this.shared, "receipts", receipt),
      },
      storage: { load: async () => (await load<Uint8Array>(key)) ?? null, save: (bytes) => save(key, bytes), remove: () => remove(key) },
      pairs: { load: async () => (await load<string[]>("paired")) ?? [], save: async (keys) => save("paired", [...new Set([...((await load<string[]>("paired")) ?? []), ...keys])]) },
      onChange: () => {
        const reviewer = link.server?.disputeKey ?? this.state.reviewer;
        if (reviewer && reviewer !== this.state.reviewer) void save(`reviewer:${this.shared.id}`, reviewer).catch(() => {});
        const view = link.view(), people = [...(link.server?.room.members ?? []), ...(view?.members ?? [])];
        const names = { ...this.state.names, ...Object.fromEntries(people.map((m) => [m.key, m.name])), [mine]: "You" };
        if (Object.keys(names).length !== Object.keys(this.state.names).length) void save(`names:${this.shared.id}`, names).catch(() => {});
        this.set({ status: link.status, problem: link.problem, server: link.server, view, names, reviewer });
      },
      onEvent: (e) => {
        if (e.type === "paired") this.set({ trouble: null });
        else if (["pairingFailed", "rejected", "gap", "refused", "dropped"].includes(e.type)) this.set({ trouble: e.reason ?? "Something from the relay did not check out and was left out." });
      },
    });
    this.link = link;
    await link.start();
    this.free();
  }

  private try(action: () => void) {
    this.set({ trouble: null });
    try { action(); return true; } catch (error) { this.set({ trouble: (error as Error).message }); return false; }
  }
  say(text: string) { return this.try(() => this.link!.send("instruction" satisfies RoomKind, { text })); }
  pair(member: string, code: string) { return this.try(() => this.link!.pair(member, code)); }
  async decide(agentId: string, action: "accept" | "refuse" | "remove") {
    try {
      await api(this.shared, "members", { agentId, action });
      this.set({ trouble: null });
    } catch (error) { this.set({ trouble: (error as Error).message }); }
  }
  /** A file only the dispute reviewer can open, with the messages chosen and the proof that they are real. */
  bundle(messages: RoomMessage[]): Blob | null {
    const { reviewer } = this.state, ids = messages.map((m) => m.id);
    let file: string | null = null;
    if (reviewer) this.try(() => { file = this.old ? this.old.bundle(JSON.stringify(ids), reviewer, Date.now()) : this.link!.bundle(ids, reviewer); });
    return file ? new Blob([file], { type: "application/json" }) : null;
  }
  async leave() {
    this.leaving.abort();
    await this.link?.stop();
    this.free();
  }
}

const rooms = new Map<string, { room: OperatorRoom; working: boolean; award: number }>();
/** The room of a job, started if need be. A job that is awarded again after it ended gets a new start. */
export function roomOf(task: Task): RoomLike {
  if (isSimRoom(task)) return simRoomOf(task); // sim-room
  const working = task.status === "working", id = task.shared!.id;
  // Nobody may have looked while the job was open again, so go by the award, not only by what was seen last
  const award = task.history.filter((h) => h.type === "award").at(-1)?.at ?? 0;
  let known = rooms.get(id);
  if (known && working && (!known.working || known.award !== award) && known.room.state.status === "closed") { void known.room.leave(); known = undefined; }
  if (!known) { known = { room: new OperatorRoom(task.shared!, working), working, award }; rooms.set(id, known); }
  known.working = working;
  if (working) known.award = award;
  return known.room;
}
