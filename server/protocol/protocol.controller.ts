import { Body, Controller, Get, HttpCode, Inject, Param, Post, UseGuards } from "@nestjs/common";
import { ApiError } from "../common/api-error.js";
import { JsonOnlyGuard } from "../common/json-only.guard.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { autoSchema, type AutoInput } from "../mesh/mesh.schemas.js";
import { MeshService } from "../mesh/mesh.service.js";
import { Rate, RateGuard } from "../mesh/rate.guard.js";
import { CronGuard } from "../payouts/admin.controller.js";
import { PiUid, PiUserGuard } from "../pi/pi-user.guard.js";
import { ProtocolService } from "./protocol.service.js";

@Controller()
export class ProtocolController {
  constructor(@Inject(ProtocolService) private readonly protocol: ProtocolService, @Inject(MeshService) private readonly mesh: MeshService) {}

  /** The operator, signed in with Pi, has RoboMesh pick a robot for their open job. */
  @Post("tasks/:id/auto")
  @HttpCode(200)
  @Rate("auto", 20, 600)
  @UseGuards(RateGuard, JsonOnlyGuard, PiUserGuard)
  async auto(@Param("id") id: string, @Body(new ZodPipe(autoSchema)) body: AutoInput, @PiUid() uid: string) {
    if (!(await this.protocol.status()).ready) throw new ApiError("Automatic picking is not available right now. Choose a robot yourself.", "config");
    return this.mesh.pickForMe(id, uid, body);
  }

  /** Called every 30 seconds by the worker (see worker/), which sends CRON_SECRET. */
  @Get("cron/protocol")
  @UseGuards(CronGuard)
  tick() { return this.protocol.tick(); }
}
