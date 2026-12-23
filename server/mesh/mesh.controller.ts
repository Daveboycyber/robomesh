import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Req, UseGuards } from "@nestjs/common";
import type { Request } from "express";
import { JsonOnlyGuard } from "../common/json-only.guard.js";
import { ZodPipe } from "../common/zod.pipe.js";
import { PiUid, PiUser, PiUserGuard } from "../pi/pi-user.guard.js";
import { AgentGuard, Me, SignedBy } from "./agent.guard.js";
import {
  actionSchema, agentSchema, answerSchema, bidSchema, claimSchema, failSchema, observationSchema, placeSchema, subtaskSchema, taskSchema, workSchema,
  type ActionInput, type AgentInput, type AnswerInput, type BidInput, type ClaimInput, type FailInput, type ObservationInput, type PlaceInput, type SubtaskInput, type TaskInput, type WorkInput,
} from "./mesh.schemas.js";
import { MeshService } from "./mesh.service.js";
import type { SharedAgent, Signed } from "./mesh.types.js";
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

  /** Everyone: the key RoboMesh signs awards with. Null until the server has one. */
  @Get("identity")
  @Rate("read", 120, 60)
  identity() { return { protocol: "robomesh/1", meshKey: this.mesh.key.publicKey() }; }

  /** Agents: join, look for work, bid, report, leave. */
  @Post("agents")
  @Rate("join", 10, 3600)
  @UseGuards(JsonOnlyGuard)
  join(@Body(new ZodPipe(agentSchema)) body: AgentInput, @Req() req: Request) { return this.mesh.join(body, req); }

  @Get("agents/me")
  @Rate("agent", 120, 60)
  @UseGuards(AgentGuard)
  work(@Me() me: SharedAgent) { return this.mesh.work(me); }

  @Delete("agents/me")
  @Rate("agent", 120, 60)
  @UseGuards(AgentGuard)
  leave(@Me() me: SharedAgent) { return this.mesh.leave(me); }

  /** A one-time code for the agent's owner to claim it with, so its pay goes to them. */
  @Post("agents/me/claim")
  @HttpCode(200)
  @Rate("agent", 120, 60)
  @UseGuards(AgentGuard)
  claimCode(@Me() me: SharedAgent) { return this.mesh.claimCode(me); }

  @Post("bids")
  @HttpCode(200)
  @Rate("agent", 120, 60)
  @UseGuards(JsonOnlyGuard, AgentGuard)
  bid(@Body(new ZodPipe(bidSchema)) body: BidInput, @Me() me: SharedAgent) { return this.mesh.bid(me, body); }

  @Post("work")
  @HttpCode(200)
  @Rate("agent", 120, 60)
  @UseGuards(JsonOnlyGuard, AgentGuard)
  report(@Body(new ZodPipe(workSchema)) body: WorkInput, @Me() me: SharedAgent, @SignedBy() signed?: Signed) {
    return this.mesh.report(me, body, signed);
  }

  /** The agent could not do the job it won: give it back. */
  @Post("failures")
  @HttpCode(200)
  @Rate("agent", 120, 60)
  @UseGuards(JsonOnlyGuard, AgentGuard)
  failed(@Body(new ZodPipe(failSchema)) body: FailInput, @Me() me: SharedAgent) { return this.mesh.fail(me, body); }

  @Post("disputes")
  @HttpCode(200)
  @Rate("agent", 120, 60)
  @UseGuards(JsonOnlyGuard, AgentGuard)
  answer(@Body(new ZodPipe(answerSchema)) body: AnswerInput, @Me() me: SharedAgent, @SignedBy() signed?: Signed) {
    return this.mesh.answer(me, body, signed);
  }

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

  /** The agent that won a task posts a subtask under it. Returns the subtask and its key, once. */
  @Post("subtasks")
  @HttpCode(200)
  @Rate("agent", 60, 60)
  @UseGuards(JsonOnlyGuard, AgentGuard)
  delegate(@Body(new ZodPipe(subtaskSchema)) body: SubtaskInput, @Me() me: SharedAgent) {
    return this.mesh.delegate(me, body);
  }

  /** Owners, signed in with Pi: claim an agent with its code, and see what it has earned. */
  /** An agent publishes a named place others can use. */
  @Post("places")
  @HttpCode(200)
  @Rate("agent", 60, 60)
  @UseGuards(JsonOnlyGuard, AgentGuard)
  place(@Body(new ZodPipe(placeSchema)) body: PlaceInput, @Me() me: SharedAgent) {
    return this.mesh.publishPlace(me, body);
  }

  /** An agent publishes a short observation, optionally tied to a place. */
  @Post("observations")
  @HttpCode(200)
  @Rate("agent", 60, 60)
  @UseGuards(JsonOnlyGuard, AgentGuard)
  observation(@Body(new ZodPipe(observationSchema)) body: ObservationInput, @Me() me: SharedAgent) {
    return this.mesh.publishObservation(me, body);
  }

  @Post("owners/claim")
  @HttpCode(200)
  @Rate("claim", 10, 600)
  @UseGuards(JsonOnlyGuard, PiUserGuard)
  claim(@Body(new ZodPipe(claimSchema)) body: ClaimInput, @PiUser() user: { uid: string; username: string }) {
    return this.mesh.claim(body.code, user);
  }

  @Get("owners/me")
  @Rate("read", 120, 60)
  @UseGuards(PiUserGuard)
  owned(@PiUid() uid: string) { return this.mesh.owned(uid); }
}
