import { createParamDecorator, Inject, Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import { MeshService } from "./mesh.service.js";
import type { SharedAgent, Signed } from "./mesh.types.js";
import { bearer } from "./secrets.js";

type AsAgent = Request & { agent?: SharedAgent; signed?: Signed };

/**
 * Lets an agent in by the token it got when it joined. An agent that joined with a key must also
 * sign the request, so a token that leaked is no use without the key.
 */
@Injectable()
export class AgentGuard implements CanActivate {
  constructor(@Inject(MeshService) private readonly mesh: MeshService) {}
  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AsAgent>();
    const agent = await this.mesh.agentByToken(bearer(req));
    if (agent.publicKey) req.signed = await this.mesh.assertSigned(req, agent.publicKey);
    req.agent = agent;
    return true;
  }
}
export const Me = createParamDecorator((_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<AsAgent>().agent);
/** The signed request, when the agent signs. Kept with what it reported, as evidence. */
export const SignedBy = createParamDecorator((_: unknown, context: ExecutionContext) => context.switchToHttp().getRequest<AsAgent>().signed);
