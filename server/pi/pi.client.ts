import { Injectable, Logger } from "@nestjs/common";
import { ApiError } from "../common/api-error.js";

const PI_API = "https://api.minepi.com/v2";
const TIMEOUT_MS = 8000;

export interface PiPayment {
  identifier?: string;
  user_uid?: string;
  from_address?: string;
  to_address?: string;
  network?: string;
  amount?: number;
  memo?: string;
  direction?: string;
  metadata?: { intentId?: unknown; issuedAt?: unknown; proof?: unknown; taskId?: unknown; payoutId?: unknown } | null;
  status?: {
    developer_approved?: boolean;
    developer_completed?: boolean;
    cancelled?: boolean;
    user_cancelled?: boolean;
  };
  transaction?: { txid?: string } | null;
}

type Action = "approve" | "complete" | "cancel";

/** The only place that talks to the Pi Platform API, and the only one that sends the key. */
@Injectable()
export class PiClient {
  private readonly log = new Logger("Pi");

  /** Read on each use, so a key is never kept anywhere else. */
  key(): string | null {
    return process.env.PI_NETWORK_API_KEY?.trim() || null;
  }

  requireKey(): string {
    const key = this.key();
    if (!key) throw new ApiError("Payments are not set up on this server yet.", "config");
    return key;
  }

  /** Who a Pi access token belongs to, according to Pi. */
  async me(accessToken: string): Promise<string> {
    return (await this.user(accessToken)).uid;
  }

  async user(accessToken: string): Promise<{ uid: string; username: string }> {
    let me: { uid?: unknown; username?: unknown } | null;
    try {
      me = (await this.send("/me", `Bearer ${accessToken}`)) as { uid?: unknown; username?: unknown } | null;
    } catch (error) {
      if (error instanceof ApiError && error.code === "rejected") {
        throw new ApiError("Your Pi sign-in has expired. Sign in again.", "signin");
      }
      throw error;
    }
    if (typeof me?.uid !== "string" || !me.uid) throw new ApiError("Sign in with Pi first.", "signin");
    return { uid: me.uid, username: typeof me.username === "string" ? me.username.slice(0, 40) : "" };
  }

  /** App to user: ask Pi to open a payment from the app wallet to this user. */
  async createPayout(payment: { amount: number; memo: string; metadata: object; uid: string }): Promise<PiPayment> {
    return (await this.send("/payments", `Key ${this.requireKey()}`, "POST", { payment })) as PiPayment;
  }

  /** App-to-user payments Pi still has open, for picking one up after a crash. */
  async openPayouts(): Promise<PiPayment[]> {
    const data = (await this.send("/payments/incomplete_server_payments", `Key ${this.requireKey()}`)) as { incomplete_server_payments?: PiPayment[] } | null;
    return data?.incomplete_server_payments ?? [];
  }

  async payment(id: string): Promise<PiPayment | null> {
    return (await this.send(`/payments/${encodeURIComponent(id)}`, `Key ${this.requireKey()}`)) as PiPayment | null;
  }

  /**
   * Run an action on a payment. If Pi's answer is an error or gets lost, look again before
   * reporting failure: the action may already have gone through.
   */
  async act(id: string, action: Action, done: (p: PiPayment | null) => boolean, body?: object): Promise<void> {
    try {
      await this.send(`/payments/${encodeURIComponent(id)}/${action}`, `Key ${this.requireKey()}`, "POST", body);
    } catch (error) {
      if (!done(await this.payment(id).catch(() => null))) throw error;
    }
  }

  private async send(path: string, authorization: string, method = "GET", body?: object): Promise<unknown> {
    let response: globalThis.Response;
    let raw: string;
    try {
      response = await fetch(`${PI_API}${path}`, {
        method,
        headers: { Authorization: authorization, ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      raw = await response.text();
    } catch {
      throw new ApiError("Pi Network did not answer in time.", "unreachable", true);
    }
    if (response.status >= 500 || response.status === 429) {
      throw new ApiError("Pi Network is having trouble right now.", "unreachable", true);
    }
    if (!response.ok) {
      this.log.warn(`Pi refused a ${method} request with ${response.status}`);
      throw new ApiError(`Pi Network refused this request (${response.status}).`, "rejected");
    }
    try {
      return raw ? JSON.parse(raw) : null;
    } catch {
      throw new ApiError("Pi Network sent an answer we could not read.", "unreachable", true);
    }
  }
}
