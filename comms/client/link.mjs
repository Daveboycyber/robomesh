/**
 * Keeps one member connected to its encrypted job room: the same code in the browser and in Node.js.
 *
 * It only moves bytes. Encryption and every rule about who may do what are in the Rust core
 * (comms/core). This file gets a pass from RoboMesh, carries messages to and from the relay, saves
 * the room before anything is published, and starts again after any failure.
 *
 * The relay's stream is read by number, one item after another, so nothing is missed or read out of
 * order however often the connection drops. Live messages are only a hint to go and read.
 */
import { createUser } from "@nats-io/nkeys";
import { headers, jwtAuthenticator, wsconnect } from "@nats-io/nats-core";

const REQUEST_MS = 5000;
/** Look at the stream this often even when nothing was announced. */
const IDLE_MS = 5000;
/** Get a new pass this long before the old one ends. */
const RENEW_MS = 90_000;
/** What may be said before pairing. The core has the final word. */
const OPEN_KINDS = ["instruction", "status", "note"];
const text = new TextEncoder(), decode = new TextDecoder();
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

export class RoomLink {
  /**
   * @param {object} o
   * @param {any} o.Room the Room class from comms/pkg/room.js, ready to use
   * @param {"operator" | "robot"} o.side
   * @param {Uint8Array} o.identity 32-byte seed of this member's Ed25519 key
   * @param {object} o.api calls to RoboMesh: ask(input), progress(input), receipt(receipt)
   * @param {object} o.storage load(), save(bytes), remove(): private to this device
   * @param {object} [o.pairs] load(), save(keys): identity keys paired with before
   * @param {(event: any) => void} [o.onEvent]
   * @param {() => void} [o.onChange]
   * @param {number} [o.pollMs]
   */
  constructor({ Room, side, identity, api, storage, pairs, onEvent = () => {}, onChange = () => {}, pollMs = 4000 }) {
    Object.assign(this, { Room, side, identity, api, storage, pairs, onEvent, onChange, pollMs });
    /** "connecting" | "online" | "offline" | "waiting" | "closed" */
    this.status = "connecting";
    /** Why, in words for people */
    this.problem = null;
    /** What RoboMesh last said about the room */
    this.server = null;
    this.room = null;
    this.roomId = null;
    this.stopped = false;
    this.saving = Promise.resolve();
    this.wakers = new Set();
    this.woken = false;
    /** Said before the room was open */
    this.early = [];
  }

  /** Runs until the room closes or `stop` is called. */
  start() {
    this.running ??= this.run();
    return this.running;
  }
  /** Leave for now. The room can be picked up again later from storage. */
  async stop() {
    this.stopped = true;
    this.wake();
    await this.running?.catch(() => {});
    await this.saving;
  }

  view() { return this.room ? JSON.parse(this.room.view()) : null; }

  /** Queue a message. It waits here, across restarts, until the relay has it. */
  send(kind, body) {
    if (!this.room) {
      // A robot sets off before it has reached RoboMesh. Keep what it says; hold back what is private.
      if (this.status === "closed") throw Object.assign(new Error("The room is closed."), { code: "closed" });
      if (!OPEN_KINDS.includes(kind)) throw Object.assign(new Error("The room is not open yet."), { code: "not-paired" });
      this.early.push([kind, body]);
      return null;
    }
    const id = this.room.send(kind, JSON.stringify(body), Date.now());
    this.changed();
    return id;
  }
  pair(member, code) {
    if (!this.room) throw new Error("The room is not open yet.");
    this.room.pair(member, code, Date.now());
    this.changed();
  }
  bundle(ids, reviewerKey) { return this.room.bundle(JSON.stringify(ids), reviewerKey, Date.now()); }

  /** Wait until everything queued is in the relay. Gives up after `ms` in which nothing got through, or after `most`. */
  async flushed(ms = 10_000, most = 60_000) {
    const last = Date.now() + most;
    let end = Date.now() + ms, left = Infinity;
    while (Date.now() < Math.min(end, last) && this.status !== "closed" && this.room) {
      const { queued } = this.view();
      if (!queued) break;
      if (queued < left) end = Date.now() + ms;
      left = queued;
      await sleep(50);
    }
    return !this.room || !this.view().queued;
  }
  /** This member is done: send what is left, sign a receipt, delete the keys. */
  async finish(reason = "the job is over.", keepMessages = false) {
    await this.flushed();
    this.stopped = true;
    this.wake();
    await this.running?.catch(() => {});
    await this.close(reason, keepMessages);
  }

  // ── inside ────────────────────────────────────────────────────────────────────────────────────

  wake() { this.woken = true; for (const w of [...this.wakers]) w(); }
  /** Until woken, or `ms` pass. A wake that came while we were busy counts. */
  pause(ms) {
    if (this.woken) { this.woken = false; return Promise.resolve(); }
    return new Promise((done) => {
      const end = () => { this.woken = false; clearTimeout(timer); this.wakers.delete(end); done(); };
      const timer = setTimeout(end, ms);
      this.wakers.add(end);
    });
  }
  changed() { void this.save(); this.wake(); this.onChange(); }
  setStatus(status, problem = null) {
    if (this.status === status && this.problem === problem) return;
    this.status = status;
    this.problem = problem;
    this.onChange();
  }
  /** Saves happen one after another and always write the newest state. */
  save() {
    const write = async () => { if (this.room) await this.storage.save(this.room.save()); };
    this.saving = this.saving.catch(() => {}).then(write);
    return this.saving;
  }

  async run() {
    let failures = 0;
    while (!this.stopped && this.status !== "closed") {
      try {
        await this.session();
        failures = 0;
      } catch (error) {
        if (error?.code === "closed") { await this.close(error.message.replace(/^This room is closed: /, "")); break; }
        // Only "conflict" without "retry" is final: the job is over, or this robot is not on it.
        if ((error?.code === "conflict" && !error.retry) || error?.code === "forbidden" || error?.code === "gone") {
          await this.close(error.message);
          break;
        }
        failures++;
        if (error?.code === "conflict") this.setStatus("waiting", error.message);
        else this.setStatus("offline", error?.message ?? String(error));
        // Spread out, so a relay that comes back is not met by everyone at once.
        // Waiting for someone, on the other hand, is not a failure: look again as often as usual.
        const most = error?.code === "conflict" ? Math.max(500, this.pollMs) : 15_000;
        await this.pause(Math.min(most, 500 * 2 ** Math.min(failures, 5)) * (0.7 + Math.random() * 0.6));
      }
    }
  }

  /** One pass, one connection. Ends when the pass is about to, and `run` starts the next. */
  async session() {
    const user = createUser(), natsKey = user.getPublicKey();
    let answer = await this.api.ask({ natsKey });
    await this.adopt(answer);
    // A robot sends its key package once it has the badge that belongs in it.
    if (this.side === "robot" && this.room.keyPackage()) answer = await this.api.ask({ natsKey, keyPackage: this.room.keyPackage() });
    this.follow(answer);
    if (this.stopped) return;
    if (!answer.relay) {
      if (this.side === "operator" && !answer.open) return this.close("the job is over.", true);
      this.setStatus("waiting", this.side === "robot" ? "Waiting for the operator to let this robot in." : null);
      return this.pause(this.pollMs);
    }

    const { url, jwt, inbox, stream, expires } = answer.relay;
    const nc = await wsconnect({
      servers: url, authenticator: jwtAuthenticator(jwt, user.getSeed()), inboxPrefix: inbox,
      reconnect: false, timeout: REQUEST_MS, pingInterval: 20_000, maxPingOut: 2,
    });
    let gone = false;
    void nc.closed().then(() => { gone = true; this.wake(); });
    try {
      nc.subscribe(`room.${this.roomId}.>`, { callback: () => this.wake() });
      const relay = { nc, stream };
      const latest = await this.latest(relay);
      this.room.relayAt(latest);
      let asked = Date.now();
      while (!this.stopped && !gone && Date.now() < expires - Math.min(RENEW_MS, (expires - Date.now()) / 2)) {
        await this.pump(relay, answer.open !== false);
        if (this.stopped) break;
        this.setStatus("online");
        if (this.side === "operator" && !answer.open) return await this.close("the job is over.", true); // read to the end
        const view = this.view();
        // The operator watches for robots that want in. A robot watches only until it is in.
        if (Date.now() - asked >= this.pollMs && (this.side === "operator" || !view.joined)) {
          asked = Date.now();
          answer = { ...await this.ask(), relay: answer.relay };
          this.follow(answer);
          continue;
        }
        await this.pause(this.side === "operator" || !view.joined ? this.pollMs : IDLE_MS);
      }
      if (gone && !this.stopped) throw new Error("The connection to the relay was lost.");
    } finally {
      await nc.close().catch(() => {});
    }
  }
  /** Ask how things stand, without a new pass where that is possible. */
  ask() {
    if (this.side === "operator") return this.api.ask({});
    return this.api.ask({ natsKey: createUser().getPublicKey(), keyPackage: this.room.keyPackage() ?? undefined });
  }

  /** Make our room match the one RoboMesh has: pick it up from storage, or start it. */
  async adopt(answer) {
    if (answer.state === "refused") throw Object.assign(new Error("The operator did not let this robot in."), { code: "forbidden" });
    const id = answer.room.id;
    if (this.room && this.roomId !== id) { // the operator started it again, or the job was awarded again
      this.room.free?.();
      this.room = null;
    }
    const config = async () => JSON.stringify({ meshKey: answer.meshKey, badge: answer.badge, paired: (await this.pairs?.load()) ?? [] });
    if (!this.room) {
      const saved = await this.storage.load();
      if (saved) {
        try {
          const room = this.Room.restore(saved, this.identity);
          if (JSON.parse(room.view()).room === id) this.room = room;
        } catch { /* unreadable: start again below */ }
      }
      if (!this.room) {
        // The room exists, but this device has lost its keys. Only a new room can fix that.
        if (this.side === "operator" && !answer.isNew) {
          if (!answer.open) throw Object.assign(new Error("the job is over."), { code: "closed" });
          Object.assign(answer, await this.api.ask({ fresh: true, natsKey: undefined }));
          this.room = this.Room.open(await config(), this.identity, Date.now());
          this.roomId = answer.room.id;
          await this.save();
          throw Object.assign(new Error("Starting the room again."), { code: "conflict", retry: true });
        }
        this.room = this.Room.open(await config(), this.identity, Date.now());
      }
      this.roomId = answer.room.id;
      for (const [kind, body] of this.early.splice(0)) this.room.send(kind, JSON.stringify(body), Date.now());
      await this.save();
      this.onChange();
    }
    if (this.side === "robot" && this.stale(answer)) {
      this.room.rejoin(JSON.stringify(answer.badge), Date.now());
      this.lost = false;
      this.badgeUntil = answer.badge.joinBy;
      await this.save();
    }
    if (this.side === "robot") this.badgeUntil ??= answer.badge.joinBy;
  }
  /** Lost its place, or the badge in its key package is about to run out before anyone used it. */
  stale(answer) {
    if (this.lost) return true;
    const view = this.view();
    return !view.joined && !view.closed && this.badgeUntil !== undefined && this.badgeUntil - Date.now() < 60_000 && answer.badge.joinBy > this.badgeUntil;
  }

  /** Act on what RoboMesh said about the members. */
  follow(answer) {
    this.server = answer;
    if (this.side === "robot") {
      if (answer.state === "refused" || answer.state === "out") throw Object.assign(new Error("The operator did not let this robot in."), { code: "forbidden" });
      if (answer.room.id !== this.roomId || this.stale(answer)) throw Object.assign(new Error("Joining the room again."), { code: "conflict", retry: true });
      return;
    }
    if (answer.room.id !== this.roomId) throw Object.assign(new Error("The room was started again on another device."), { code: "conflict", retry: true });
    if (!answer.open) return;
    const inside = this.view().members;
    for (const m of answer.room.members) {
      try {
        if (m.state === "in" && answer.keyPackages?.[m.id]) this.room.admit(answer.keyPackages[m.id], Date.now());
        else if ((m.state === "refused" || m.state === "out") && inside.some((x) => x.id === m.id)) this.room.remove(m.id, Date.now());
        if (this.trouble?.get(m.id)) { this.trouble.delete(m.id); }
      } catch (error) {
        // An out-of-date badge puts itself right: the robot asks again. Say anything else once.
        this.trouble ??= new Map();
        if (this.trouble.get(m.id) !== error.message) { this.trouble.set(m.id, error.message); this.onEvent({ type: "refused", member: m.id, reason: error.message }); }
      }
    }
    this.onChange();
  }

  async latest({ nc, stream }) {
    const m = await this.fetch(nc, stream, { last_by_subj: `room.${this.roomId}.>` });
    return m ? m.seq : 0;
  }
  async fetch(nc, stream, query) {
    const reply = await nc.request(`$JS.API.DIRECT.GET.${stream}`, JSON.stringify(query), { timeout: REQUEST_MS });
    if (reply.headers?.code === 404) return null;
    if (reply.headers?.code) throw new Error(`The relay answered ${reply.headers.code} ${reply.headers.description}`);
    return { seq: Number(reply.headers.get("Nats-Sequence")), subject: reply.headers.get("Nats-Subject"), data: decode.decode(reply.data) };
  }

  /**
   * Read everything new, then send everything queued, one at a time. When the relay's answer shows
   * that ours came right after the last one we read, there is nothing to read in between: that makes
   * one round trip for each message, not three. Otherwise read on, and see ours in the stream.
   */
  async pump({ nc, stream }, sending) {
    let unseen = 0, read = true;
    while (!this.stopped) {
      const item = read && await this.fetch(nc, stream, { seq: this.view().lastSeq + 1, next_by_subj: `room.${this.roomId}.>` });
      if (item) {
        unseen = 0;
        await this.take(JSON.parse(this.room.receive(item.seq, item.subject, item.data, Date.now())));
        continue;
      }
      if (!sending) return;
      const next = this.room.next(Date.now());
      await this.take(JSON.parse(this.room.takeEvents()));
      if (!next) { if (read) return; read = true; continue; } // others may have written meanwhile
      const out = JSON.parse(next);
      if (unseen > 0) await sleep(20 * unseen); // stored, but not readable yet
      if (unseen++ > 20) throw new Error("The relay took a message but does not show it.");
      await this.save(); // before publishing: a key must never be used for two different messages
      const h = headers();
      h.set("Nats-Msg-Id", out.msgId);
      const ack = (await nc.request(out.subject, text.encode(out.data), { headers: h, timeout: REQUEST_MS })).json();
      if (ack.error) throw new Error(ack.error.description === "maximum bytes exceeded" ? "The room is full." : `The relay refused a message: ${ack.error.description}`);
      // Numbers that went backwards mean the relay lost its disk and started the stream again.
      const { lastSeq } = this.view();
      if (!ack.duplicate && ack.seq <= lastSeq) this.room.relayAt(0);
      read = ack.duplicate || ack.seq !== lastSeq + 1;
      if (!read) {
        unseen = 0;
        await this.take(JSON.parse(this.room.receive(ack.seq, out.subject, out.data, Date.now())));
      }
    }
  }

  async take(events) {
    if (!events.length) return;
    await this.save();
    for (const event of events) {
      if (event.type === "paired") await this.pairs?.save(this.view().paired);
      if (event.type === "members" && this.side === "operator") void this.api.progress({ epoch: event.epoch }).catch(() => {});
      this.onEvent(event);
    }
    this.onChange();
    if (events.some((e) => e.type === "lost") && this.side === "robot") {
      this.lost = true;
      throw Object.assign(new Error("Joining the room again."), { code: "conflict", retry: true });
    }
    if (events.some((e) => e.type === "removed")) throw Object.assign(new Error("The operator took this robot out of the room."), { code: "closed" });
  }

  async close(reason, keepMessages = this.side === "operator") {
    if (this.status === "closed") return;
    if (this.room) {
      const view = this.view();
      // A receipt is the only thing that leaves the room by itself, and it holds no content.
      if (view.messages.length) await this.api.receipt(JSON.parse(this.room.receipt(Date.now()))).catch(() => {});
      this.room.close(reason, keepMessages);
      if (keepMessages) await this.save();
      else { await this.saving.catch(() => {}); await this.storage.remove(); }
      if (this.side === "operator") await this.api.progress({ finished: true }).catch(() => {});
    }
    this.setStatus("closed", reason);
    this.onEvent({ type: "closed", reason });
  }
}
