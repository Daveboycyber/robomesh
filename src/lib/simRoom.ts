/**
 * TEMPORARY, for the hackathon: a message room acted out for simulated robots, so that anyone can try
 * one without a connected robot. Nothing here is encrypted or sent, and the screen says so. Connected
 * robots never use this file: they get the real room in rooms.ts.
 *
 * To remove it: delete this file and tests/sim-room.test.mjs, then everything marked "sim-room".
 */
import type { RoomKind, RoomMember, RoomMessage } from "../../comms/client/link.mjs";
import type { Task } from "@/types";
import type { RoomLike, RoomState } from "./rooms";

/** Only jobs won by a simulated robot have a place of their own. See teamwork.begin. */
export const isSimRoom = (task: Task) => !!task.place;

const ME = "sim-operator";
const LETTERS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const newCode = () => Array.from({ length: 4 }, () => Array.from({ length: 5 }, () => LETTERS[Math.floor(Math.random() * 32)]).join("")).join("-");
const bare = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");
const JOIN_MS = 1200, ANSWER_MS = 1500, MOVE_MS = 4000, STEPS = 8;

export class SimRoom implements RoomLike {
  state: RoomState;
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private members: RoomMember[];
  private messages: RoomMessage[] = [];
  private answers: { at: number; from: string; text: string }[] = [];
  private codes = new Map<string, string>();
  private helper: "none" | "waiting" | "in" | "refused" | "out" = "none";
  private epoch = 1;
  private count = 0;
  private moved = 0;
  private step = 0;
  private readonly start: number;

  constructor(private task: Task, private readonly clock: () => number = Date.now) {
    this.start = clock();
    this.members = [{ id: ME, name: "You", role: "operator", key: ME, me: true, paired: true, asksCode: false }];
    this.state = {
      status: "connecting", problem: null, view: null, server: null, reviewer: null, trouble: null, simulated: true,
      names: { [ME]: "You", ...(task.awardedTo ? { [task.awardedTo]: task.place?.by ?? "The robot" } : {}), ...(task.part ? { [task.part.agentId]: task.part.name ?? "The helper" } : {}) },
    };
    if (task.status !== "working") this.close("There are no messages for this job in this browser.");
    else if (typeof window !== "undefined") this.timer = setInterval(() => this.tick(), 400);
  }

  subscribe = (f: () => void) => { this.listeners.add(f); return () => { this.listeners.delete(f); }; };
  read = () => this.state;
  /** The job as it is now: the room closes when the work is reported. */
  follow(task: Task) { this.task = task; }

  tick() {
    if (this.state.status === "closed") return;
    const now = this.clock(), robot = this.task.awardedTo!, part = this.task.part;
    if (this.task.status !== "working") {
      if (this.members.length > 1) this.add(robot, "status", { text: "Done. My report is on the job" });
      return this.close("the job is over.");
    }
    if (now - this.start < JOIN_MS) return;
    if (!this.members.some((m) => m.id === robot)) {
      this.join(robot, "hired");
      this.add(robot, "status", { text: "On my way" });
      return this.show();
    }
    let changed = false;
    if (part && this.helper === "none") { this.helper = "waiting"; changed = true; }
    if (part?.state !== "working" && this.helper === "waiting") { this.helper = "out"; changed = true; }
    if (part?.state !== "working" && this.helper === "in") {
      this.add(part!.agentId, "status", { text: part!.found });
      this.takeOut("out");
      changed = true;
    }
    for (const a of this.answers.filter((x) => x.at <= now)) {
      this.answers = this.answers.filter((x) => x !== a);
      if (this.members.some((m) => m.id === a.from)) { this.add(a.from, "note", { text: a.text }); changed = true; }
    }
    // As in a real room, nobody shares a location while anyone in it is unpaired.
    if (this.members.every((m) => m.paired) && this.step < STEPS && now - this.moved >= MOVE_MS) {
      this.moved = now;
      const { x, y } = this.task.place!, left = 1 - ++this.step / STEPS;
      this.add(robot, "location", { x: +(x - 6 * left).toFixed(1), y: +(y + 4 * left).toFixed(1) });
      changed = true;
    }
    if (changed) this.show();
  }

  say(text: string) {
    this.add(ME, "instruction", { text });
    this.answers.push({ at: this.clock() + ANSWER_MS, from: this.task.awardedTo!, text: `Received: ${text}` });
    this.show();
    return true;
  }
  pair(id: string, code: string) {
    const good = bare(code) === bare(this.codes.get(id) ?? "-");
    if (good) this.members = this.members.map((m) => (m.id === id ? { ...m, paired: true } : m));
    this.show(good ? null : "The code did not match. Check it on the robot and try again.");
    return good;
  }
  async decide(id: string, action: "accept" | "refuse" | "remove") {
    if (action === "accept" && this.helper === "waiting") {
      this.helper = "in";
      this.epoch++;
      this.join(id, "helper");
      this.add(id, "status", { text: this.task.part!.title });
    } else if (action !== "accept") this.takeOut("refused");
    this.show();
  }
  bundle() { return null; }

  private join(id: string, role: "hired" | "helper") {
    this.codes.set(id, newCode());
    this.members = [...this.members, { id, name: this.state.names[id], role, key: id, me: false, paired: false, asksCode: true }];
  }
  private takeOut(how: "refused" | "out") {
    const id = this.task.part?.agentId;
    if (this.members.some((m) => m.id === id)) this.epoch++;
    this.members = this.members.filter((m) => m.id !== id);
    this.helper = how;
  }
  private add(from: string, kind: RoomKind, body: object) {
    this.messages = [...this.messages, { id: `sim-${++this.count}`, kind, body: JSON.stringify(body), at: this.clock(), from, sig: "" }];
  }
  private close(reason: string) {
    clearInterval(this.timer);
    this.show(null, { status: "closed", problem: reason });
  }
  private show(trouble: string | null = null, more: Partial<RoomState> = {}) {
    const { task, members, epoch } = this, closed = more.status === "closed" ? more.problem ?? "" : null;
    const room = `sim-${task.id}`, until = this.start + 48 * 3_600_000;
    this.state = {
      ...this.state, status: "online", trouble, simCodes: Object.fromEntries(this.codes), ...more,
      view: {
        room, role: "operator", joined: true, closed, until, epoch, members, privateBlocked: null, pairCode: null,
        paired: members.filter((m) => m.paired && !m.me).map((m) => m.key), queued: 0, messages: this.messages, lastSeq: this.count,
      },
      server: {
        open: !closed,
        room: {
          id: room, taskId: task.id, until, epoch, operatorKey: ME, receipts: [],
          members: this.helper === "waiting" && task.part ? [{ id: task.part.agentId, name: this.state.names[task.part.agentId], role: "helper", key: task.part.agentId, state: "waiting", at: this.start }] : [],
        },
      },
    };
    for (const f of this.listeners) f();
  }
}

const rooms = new Map<string, { room: SimRoom; at: number }>();
/** The acted-out room of a job. A job given to another robot gets a new one. */
export function simRoomOf(task: Task): SimRoom {
  let known = rooms.get(task.id);
  if (!known || known.at !== task.place!.at) { known = { room: new SimRoom(task), at: task.place!.at }; rooms.set(task.id, known); }
  known.room.follow(task);
  return known.room;
}
