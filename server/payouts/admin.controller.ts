import { timingSafeEqual } from "node:crypto";
import { Body, Controller, Get, HttpCode, Inject, Injectable, Param, Post, UseGuards, type CanActivate, type ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import { ApiError } from "../common/api-error.js";
import { JsonOnlyGuard } from "../common/json-only.guard.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { resolveSchema, verifySchema } from "../mesh/mesh.schemas.js";
import { AGENT_ID } from "../mesh/identity.js";
import { MeshService } from "../mesh/mesh.service.js";
import { bearer, sha256 } from "../mesh/secrets.js";
import { RoomsService } from "../rooms/rooms.service.js";
import { PayoutsService } from "./payouts.service.js";

const same = (given: string, secret: string) => timingSafeEqual(Buffer.from(sha256(given)), Buffer.from(sha256(secret)));

function guardWith(name: "ADMIN_TOKEN" | "CRON_SECRET") {
  @Injectable()
  class SecretGuard implements CanActivate {
    canActivate(context: ExecutionContext): boolean {
      const secret = process.env[name]?.trim();
      if (!secret || secret.length < 24) throw new ApiError("This is not set up on this server.", "config");
      if (!same(bearer(context.switchToHttp().getRequest<Request>()), secret)) throw new ApiError("Not allowed.", "forbidden");
      return true;
    }
  }
  return SecretGuard;
}
const AdminGuard = guardWith("ADMIN_TOKEN");
export const CronGuard = guardWith("CRON_SECRET");

/** For RoboMesh itself, with ADMIN_TOKEN: payouts, disputes nobody could settle, verified makers. */
@Controller("admin")
@UseGuards(AdminGuard)
export class AdminController {
  constructor(@Inject(PayoutsService) private readonly payouts: PayoutsService, @Inject(MeshService) private readonly mesh: MeshService) {}

  @Get("payouts")
  list() { return this.payouts.list(); }

  @Post("payouts/run")
  @HttpCode(200)
  async run() { await this.mesh.sweep(); return this.payouts.run(); }

  @Post("payouts/:id/retry")
  @HttpCode(200)
  retry(@Param("id") id: string) {
    if (!/^po_ts_[a-f0-9]{12}_(owner|refund)$/.test(id)) throw new ApiError("That id is not valid.");
    return this.payouts.retry(id);
  }

  @Post("tasks/:id/resolve")
  @HttpCode(200)
  @UseGuards(JsonOnlyGuard)
  resolve(@Param("id") id: string, @Body(new ZodPipe(resolveSchema)) body: { refund: number }) {
    if (!/^ts_[a-f0-9]{12}$/.test(id)) throw new ApiError("That id is not valid.");
    return this.mesh.resolve(id, body.refund);
  }

  @Post("agents/:id/verify")
  @HttpCode(200)
  @UseGuards(JsonOnlyGuard)
  verify(@Param("id") id: string, @Body(new ZodPipe(verifySchema)) body: { verified: boolean }) {
    if (!AGENT_ID.test(id)) throw new ApiError("That id is not valid.");
    return this.mesh.verifyMaker(id, body.verified);
  }
}

/** Called on a schedule by Vercel (see vercel.json), which sends CRON_SECRET. */
@Controller("cron")
@UseGuards(CronGuard)
export class CronController {
  constructor(
    @Inject(PayoutsService) private readonly payouts: PayoutsService,
    @Inject(MeshService) private readonly mesh: MeshService,
    @Inject(RoomsService) private readonly rooms: RoomsService,
  ) {}

  @Get()
  async tick() {
    await this.mesh.sweep();
    await this.rooms.sweep();
    return this.payouts.run();
  }
}
