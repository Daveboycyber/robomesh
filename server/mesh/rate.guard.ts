import { Inject, Injectable, SetMetadata, type CanActivate, type ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import { ApiError } from "../common/api-error.js";
import { Store } from "../store/store.js";
import { sha256 } from "./secrets.js";

const RATE = "rate";
/** At most `max` calls in `seconds` from one network address. */
export const Rate = (name: string, max: number, seconds: number) => SetMetadata(RATE, { name, max, seconds });

/** Count one call against a rule, and refuse it once the rule is used up. */
export async function countCall(store: Store, req: Request, name: string, max: number, seconds: number) {
  // Vercel writes x-real-ip itself. Anywhere else a caller could make it up.
  const from = (process.env.VERCEL && req.headers["x-real-ip"]) || req.socket.remoteAddress || "unknown";
  const slot = Math.floor(Date.now() / (seconds * 1000));
  const used = await store.count(`rate:${name}:${sha256(String(from)).slice(0, 24)}:${slot}`, seconds);
  if (used > max) throw new ApiError("Too many requests. Wait a little and try again.", "limit");
}

/** Also turns every mesh call away when there is no database to share through. */
@Injectable()
export class RateGuard implements CanActivate {
  constructor(@Inject(Store) private readonly store: Store) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.store.ready) throw new ApiError("The shared mesh is not set up on this server yet.", "config");
    const rule = Reflect.getMetadata(RATE, context.getHandler()) as { name: string; max: number; seconds: number } | undefined;
    if (!rule) return true;
    await countCall(this.store, context.switchToHttp().getRequest<Request>(), rule.name, rule.max, rule.seconds);
    return true;
  }
}
