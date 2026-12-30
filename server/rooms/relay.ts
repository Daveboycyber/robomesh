import { setDefaultAutoSelectFamilyAttemptTimeout } from "node:net";
import { Injectable } from "@nestjs/common";
import { encodeUser } from "@nats-io/jwt";
import { jwtAuthenticator, nkeys, wsconnect } from "@nats-io/nats-core";
import { ApiError } from "../common/api-error.js";

/** Node.js gives up on an address after 250 ms, which a far relay or a weak signal can exceed. Then no connection is made at all. */
setDefaultAutoSelectFamilyAttemptTimeout(2500);

/** How long a relay pass lasts. Clients ask again before it ends, which is when a robot that was taken out loses it. */
export const PASS_MS = 10 * 60_000;
const TIMEOUT_MS = 5000;
/** NATS: stream name already in use, with other settings. Ours differ only in how long is left. */
const STREAM_EXISTS = 10058;
const text = new TextEncoder();

export interface Pass { url: string; jwt: string; expires: number; stream: string; inbox: string }

export const streamOf = (roomId: string) => `ROOM_${roomId}`;

/**
 * The NATS relay: it carries encrypted messages and keeps them for members who are offline. This
 * server makes and deletes one stream per room, and signs short passes that open only that room.
 * It never subscribes to a room.
 */
@Injectable()
export class Relay {
  private get settings() {
    const env = process.env;
    const url = env.RELAY_URL?.trim(), account = env.RELAY_ACCOUNT?.trim(), seed = env.RELAY_SIGNING_SEED?.trim();
    return url && account && seed ? { url, account, seed } : null;
  }
  get ready(): boolean { return this.settings !== null; }

  private need() {
    const settings = this.settings;
    if (!settings) throw new ApiError("Encrypted rooms are not set up on this server yet.", "config");
    return settings;
  }

  private jwt(name: string, user: string, exp: number, pub: string[], sub: string[]): Promise<string> {
    const { account, seed } = this.need();
    return encodeUser(name, user, nkeys.fromSeed(text.encode(seed)), {
      issuer_account: account, pub: { allow: pub, deny: [] }, sub: { allow: sub, deny: [] },
      subs: 8, payload: 1_000_000, data: -1, bearer_token: false,
    }, { exp: Math.floor(exp / 1000), scopedUser: false });
  }

  /** A pass for one member and one room. `send` is off once the job is over: then it can only catch up. */
  async pass(roomId: string, memberId: string, natsKey: string, until: number, send: boolean): Promise<Pass> {
    const { url } = this.need();
    const stream = streamOf(roomId), inbox = `_INBOX_${roomId}_${memberId}`, expires = Math.min(Date.now() + PASS_MS, until);
    const jwt = await this.jwt(memberId, natsKey, expires, [
      `$JS.API.DIRECT.GET.${stream}`,
      // Members write only under their own name, and only the operator changes who is in.
      ...(send ? [`room.${roomId}.msg.${memberId}`] : []),
      ...(send && memberId === "operator" ? [`room.${roomId}.control`] : []),
    ], [`room.${roomId}.>`, `${inbox}.>`]);
    return { url, jwt, expires, stream, inbox };
  }

  private async admin(action: "CREATE" | "DELETE", roomId: string, config?: object): Promise<void> {
    const { url } = this.need();
    const user = nkeys.createUser(), stream = streamOf(roomId), inbox = `_INBOX_api_${roomId}`;
    const jwt = await this.jwt("robomesh-api", user.getPublicKey(), Date.now() + 60_000, [`$JS.API.STREAM.${action}.${stream}`], [`${inbox}.>`]);
    let reply: { error?: { code: number; err_code?: number; description: string } };
    try {
      const nc = await wsconnect({ servers: url, authenticator: jwtAuthenticator(jwt, user.getSeed()), inboxPrefix: inbox, reconnect: false, timeout: TIMEOUT_MS });
      try {
        reply = (await nc.request(`$JS.API.STREAM.${action}.${stream}`, config ? JSON.stringify(config) : undefined, { timeout: TIMEOUT_MS })).json();
      } finally {
        await nc.close();
      }
    } catch {
      throw new ApiError("The message relay is not answering right now.", "unreachable", true);
    }
    // Two members arriving together both ask for the stream. The second finds it there already.
    const fine = action === "DELETE" ? reply.error?.code === 404 : reply.error?.err_code === STREAM_EXISTS;
    if (reply.error && !fine) {
      console.error(`relay ${action} ${stream}: ${reply.error.description}`);
      throw new ApiError("The message relay could not open the room.", "unreachable", true);
    }
  }

  /** Safe to repeat. */
  open(roomId: string, until: number): Promise<void> {
    return this.admin("CREATE", roomId, {
      name: streamOf(roomId), subjects: [`room.${roomId}.>`], retention: "limits", storage: "file", num_replicas: 1,
      // When full it refuses new messages. Dropping old ones could lose a key change without anyone knowing.
      discard: "new", max_bytes: 64_000_000, max_msg_size: 1_000_000, max_msgs: -1, max_consumers: -1,
      // The relay deletes everything by itself, even if this server never asks it to.
      max_age: Math.max(60_000, until - Date.now()) * 1e6,
      duplicate_window: 60e9, allow_direct: true, deny_delete: true, deny_purge: true,
    });
  }
  remove(roomId: string): Promise<void> { return this.admin("DELETE", roomId); }
}
