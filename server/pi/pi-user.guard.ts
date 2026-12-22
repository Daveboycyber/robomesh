import { createParamDecorator, Inject, Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import { ApiError } from "../common/api-error.js";
import { PiClient } from "./pi.client.js";

type SignedIn = Request & { piUid?: string; piUser?: { uid: string; username: string } };

/** Asks Pi who is calling. What the browser says about its own user is never trusted. */
@Injectable()
export class PiUserGuard implements CanActivate {
  constructor(@Inject(PiClient) private readonly pi: PiClient) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<SignedIn>();
    const token = /^Bearer ([\x21-\x7e]{1,4096})$/.exec(req.headers.authorization ?? "")?.[1];
    if (!token) throw new ApiError("Sign in with Pi first.", "signin");
    req.piUser = await this.pi.user(token);
    req.piUid = req.piUser.uid;
    return true;
  }
}

/** The Pi user id found by PiUserGuard. */
export const PiUid = createParamDecorator((_: unknown, context: ExecutionContext) =>
  context.switchToHttp().getRequest<SignedIn>().piUid);

/** The Pi user found by PiUserGuard, with their username. */
export const PiUser = createParamDecorator((_: unknown, context: ExecutionContext) =>
  context.switchToHttp().getRequest<SignedIn>().piUser);
