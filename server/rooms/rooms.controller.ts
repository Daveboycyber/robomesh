import { Body, Controller, HttpCode, Inject, Param, Post, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { ApiError } from "../common/api-error.js";
import { JsonOnlyGuard } from "../common/json-only.guard.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { AgentGuard, Me } from "../mesh/agent.guard.js";
import type { SharedAgent } from "../mesh/mesh.types.js";
import { Rate, RateGuard } from "../mesh/rate.guard.js";
import { bearer } from "../mesh/secrets.js";
import { memberSchema, operatorSchema, progressSchema, receiptSchema, robotSchema, type MemberInput, type OperatorInput, type ProgressInput, type ReceiptInput, type RobotInput } from "./rooms.schemas.js";
import { RoomsService } from "./rooms.service.js";

const taskId = (id: string) => {
  if (!/^ts_[a-f0-9]{12}$/.test(id)) throw new ApiError("That job id is not valid.");
  return id;
};

/** Encrypted job rooms. Everything here is about who and until when, never about what is said. */
@Controller("rooms/:id")
@UseGuards(RateGuard, JsonOnlyGuard)
export class RoomsController {
  constructor(@Inject(RoomsService) private readonly rooms: RoomsService) {}

  /** The operator, holding the job's key */
  @Post("operator") @HttpCode(200) @Rate("room", 300, 60)
  operator(@Param("id") id: string, @Body(new ZodPipe(operatorSchema)) body: OperatorInput, @Req() req: Request) {
    return this.rooms.operator(taskId(id), bearer(req), body);
  }
  @Post("members") @HttpCode(200) @Rate("act", 60, 60)
  member(@Param("id") id: string, @Body(new ZodPipe(memberSchema)) body: MemberInput, @Req() req: Request) {
    return this.rooms.member(taskId(id), bearer(req), body);
  }
  @Post("progress") @HttpCode(200) @Rate("room", 300, 60)
  progress(@Param("id") id: string, @Body(new ZodPipe(progressSchema)) body: ProgressInput, @Req() req: Request) {
    return this.rooms.progress(taskId(id), bearer(req), body);
  }

  /** The hired robot, or a helper it hired */
  @Post("robot") @HttpCode(200) @Rate("roomrobot", 300, 60) @UseGuards(AgentGuard)
  robot(@Param("id") id: string, @Body(new ZodPipe(robotSchema)) body: RobotInput, @Me() me: SharedAgent) {
    return this.rooms.robot(taskId(id), me, body);
  }

  /** Any member. The signature inside is what proves who sent it. */
  @Post("receipts") @HttpCode(200) @Rate("room", 300, 60)
  receipt(@Param("id") id: string, @Body(new ZodPipe(receiptSchema)) body: ReceiptInput) {
    return this.rooms.receipt(taskId(id), body);
  }
}
