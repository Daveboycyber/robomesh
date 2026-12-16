import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { JsonOnlyGuard } from "../common/json-only.guard.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { AgentGuard, Me } from "./agent.guard.js";
import {
  actionSchema, agentSchema, bidSchema, taskSchema, workSchema,
  type ActionInput, type AgentInput, type BidInput, type TaskInput, type WorkInput,
} from "./mesh.schemas.js";
import { MeshService } from "./mesh.service.js";
import type { SharedAgent } from "./mesh.types.js";
import { Rate, RateGuard } from "./rate.guard.js";
import { bearer } from "./secrets.js";

@Controller()
@UseGuards(RateGuard)
export class MeshController {
  constructor(@Inject(MeshService) private readonly mesh: MeshService) {}

  /** Everyone: the agents and tasks on the shared mesh. */
  @Get("mesh")
  @Rate("read", 120, 60)
  list() { return this.mesh.list(); }

  /** Agents: join, look for work, bid, report, leave. */
  @Post("agents")
  @Rate("join", 10, 3600)
  @UseGuards(JsonOnlyGuard)
  join(@Body(new ZodPipe(agentSchema)) body: AgentInput) { return this.mesh.join(body); }

  @Get("agents/me")
  @Rate("agent", 120, 60)
  @UseGuards(AgentGuard)
  work(@Me() me: SharedAgent) { return this.mesh.work(me); }

  @Delete("agents/me")
  @Rate("agent", 120, 60)
  @UseGuards(AgentGuard)
  leave(@Me() me: SharedAgent) { return this.mesh.leave(me); }

  @Post("bids")
  @HttpCode(200)
  @Rate("agent", 120, 60)
  @UseGuards(JsonOnlyGuard, AgentGuard)
  bid(@Body(new ZodPipe(bidSchema)) body: BidInput, @Me() me: SharedAgent) { return this.mesh.bid(me, body); }

  @Post("work")
  @HttpCode(200)
  @Rate("agent", 120, 60)
  @UseGuards(JsonOnlyGuard, AgentGuard)
  report(@Body(new ZodPipe(workSchema)) body: WorkInput, @Me() me: SharedAgent) { return this.mesh.report(me, body); }

  /** Operators: post a task, then change it with the key that came back. */
  @Post("tasks")
  @Rate("post", 20, 600)
  @UseGuards(JsonOnlyGuard)
  post(@Body(new ZodPipe(taskSchema)) body: TaskInput) { return this.mesh.post(body); }

  @Post("tasks/:id")
  @HttpCode(200)
  @Rate("act", 60, 60)
  @UseGuards(JsonOnlyGuard)
  act(@Param("id") id: string, @Body(new ZodPipe(actionSchema)) body: ActionInput, @Req() req: Request) {
    return this.mesh.act(id, bearer(req), body);
  }
}
