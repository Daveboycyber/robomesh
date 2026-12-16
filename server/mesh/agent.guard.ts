import { createParamDecorator, Inject, Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import { MeshService } from "./mesh.service.js";
import type { SharedAgent } from "./mesh.types.js";
import { bearer } from "./secrets.js";

type AsAgent = Request & { agent?: SharedAgent };

/** Lets an agent in by the token it got when it joined. */
@Injectable()
export class AgentGuard implements CanActivate {
  constructor(@Inject(MeshService) private readonly mesh: MeshService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AsAgent>();
    req.agent = await this.mesh.agentByToken(bearer(req));
    return true;
  }
}
export const Me = createParamDecorator((_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<AsAgent>().agent);
