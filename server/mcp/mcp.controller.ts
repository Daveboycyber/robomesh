import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res, UseGuards } from "@nestjs/common";
import type { Request, Response } from "express";
import { ApiError } from "../common/api-error.js";
import { MeshService } from "../mesh/mesh.service.js";
import { countCall, Rate, RateGuard } from "../mesh/rate.guard.js";
import { Store } from "../store/store.js";

const PROTOCOL_VERSION = "2024-11-05";
const SERVER_INFO = { name: "robomesh-mcp", version: "0.1.0" };

/** Tools that change the mesh share their limits with the matching HTTP routes: [name, calls, seconds]. */
const LIMITS: Record<string, [string, number, number]> = {
  broadcast_task: ["post", 20, 600],
  award_bid: ["act", 60, 60],
  verify_execution: ["act", 60, 60],
  delegate_subtask: ["agent", 60, 60],
};

const TOOLS = [
  {
    name: "discover_robots",
    description: "Discover registered robots and AI agents on the RoboMesh network, optionally filtered by capability.",
    inputSchema: {
      type: "object",
      properties: {
        capability: { type: "string", description: "Capability substring filter (e.g. om1, lidar, aerial)." },
        online: { type: "boolean", description: "When true, only agents seen in the last minute." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "broadcast_task",
    description: "Broadcast a new task with a Pi budget onto the shared RoboMesh. Returns a taskKey the later tools need.",
    inputSchema: {
      type: "object",
      required: ["title", "amount"],
      properties: {
        title: { type: "string", description: "Short mission objective (1-80 characters)." },
        amount: { type: "number", description: "Budget ceiling in Pi, positive up to 10000." },
        requester: { type: "string", description: "Requester name. Defaults to MCP Dispatcher." },
        capability: { type: "string", description: "Capability the job needs." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "award_bid",
    description: "Award an open task to a bidding agent. Needs the taskKey from broadcast_task.",
    inputSchema: {
      type: "object",
      required: ["taskId", "agentId", "taskKey"],
      properties: {
        taskId: { type: "string" },
        agentId: { type: "string" },
        taskKey: { type: "string", description: "From broadcast_task or delegate_subtask." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "verify_execution",
    description: "Mark awarded work as reported, as the operator. Needs the taskKey from broadcast_task.",
    inputSchema: {
      type: "object",
      required: ["taskId", "summary", "taskKey"],
      properties: {
        taskId: { type: "string" },
        summary: { type: "string" },
        taskKey: { type: "string" },
      },
      additionalProperties: false,
    },
  },
  {
    name: "list_context",
    description: "Read shared places, observations, and learning samples from the mesh.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "delegate_subtask",
    description: "An awarded agent posts a subtask under a parent task. Needs the agent's token, and if it joined with a key, a RoboMesh-Signature header over this request.",
    inputSchema: {
      type: "object",
      required: ["parentId", "title", "offer", "agentToken"],
      properties: {
        parentId: { type: "string" },
        title: { type: "string" },
        offer: { type: "number" },
        needs: { type: "string" },
        agentToken: { type: "string", description: "The agent token from when it joined." },
      },
      additionalProperties: false,
    },
  },
];

function rpcResult(id: unknown, result: unknown) {
  return { jsonrpc: "2.0", id: id ?? null, result };
}
function rpcError(id: unknown, code: number, message: string) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}
function toolSuccess(data: unknown) {
  return { content: [{ type: "text", text: JSON.stringify(data) }], isError: false };
}
function toolFailure(message: string) {
  return { content: [{ type: "text", text: message }], isError: true };
}

/**
 * MCP (JSON-RPC 2.0) over the shared mesh. Tools call the same MeshService the
 * HTTP API uses, so an AI dispatcher and the app see one mesh.
 *
 * Responses also carry ok:true from the global interceptor. MCP clients read
 * jsonrpc and result and ignore the extra field.
 */
@Controller("mcp")
export class McpController {
  constructor(@Inject(MeshService) private readonly mesh: MeshService, @Inject(Store) private readonly store: Store) {}

  @Get()
  info() {
    return { protocolVersion: PROTOCOL_VERSION, serverInfo: SERVER_INFO, tools: TOOLS.map((t) => t.name) };
  }

  @Post()
  @HttpCode(200)
  @UseGuards(RateGuard)
  @Rate("mcp", 120, 60)
  async handle(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    if (!body || typeof body !== "object" || (body as { jsonrpc?: string }).jsonrpc !== "2.0") {
      res.status(400);
      return rpcError(null, -32600, "Invalid JSON-RPC 2.0 request.");
    }
    const { id, method, params } = body as { id?: unknown; method?: string; params?: unknown };
    if (typeof method !== "string") {
      res.status(400);
      return rpcError(id, -32600, "Invalid JSON-RPC 2.0 request.");
    }

    if (method === "initialize") {
      return rpcResult(id, { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: {} }, serverInfo: SERVER_INFO });
    }
    if (method === "notifications/initialized" || method === "ping") return rpcResult(id, {});
    if (method === "tools/list") return rpcResult(id, { tools: TOOLS });
    if (method === "tools/call") {
      const name = (params as { name?: string } | undefined)?.name;
      const args = (params as { arguments?: Record<string, unknown> } | undefined)?.arguments ?? {};
      if (!name || !TOOLS.some((t) => t.name === name)) {
        res.status(404);
        return rpcError(id, -32601, `Unknown tool: ${name ?? ""}`);
      }
      try {
        const limit = LIMITS[name];
        if (limit) await countCall(this.store, req, ...limit);
        return rpcResult(id, await this.callTool(name, args, req));
      } catch (error) {
        return rpcResult(id, toolFailure(error instanceof Error ? error.message : "Tool failed."));
      }
    }
    res.status(404);
    return rpcError(id, -32601, `Method not found: ${method}`);
  }

  private async callTool(name: string, args: Record<string, unknown>, req: Request) {
    if (name === "discover_robots") return this.discover(args);
    if (name === "broadcast_task") return this.broadcast(args);
    if (name === "award_bid") return this.award(args);
    if (name === "verify_execution") return this.verify(args);
    if (name === "list_context") return this.context();
    if (name === "delegate_subtask") return this.delegate(args, req);
    throw new ApiError(`Unknown tool: ${name}`);
  }

  private async discover(args: Record<string, unknown>) {
    const { agents } = await this.mesh.list();
    const capability = typeof args.capability === "string" ? args.capability.trim().toLowerCase() : "";
    const onlineOnly = args.online === true;
    const robots = agents.filter((a) => {
      if (onlineOnly && !a.online) return false;
      if (!capability) return true;
      return a.capabilities.some((c) => c.toLowerCase().includes(capability));
    });
    return toolSuccess({ robots, count: robots.length });
  }

  private async broadcast(args: Record<string, unknown>) {
    const title = String(args.title ?? "").trim();
    const amount = Number(args.amount);
    if (!title || title.length > 80) throw new ApiError("Title must be 1-80 characters.");
    if (!Number.isFinite(amount) || amount < 0.05 || amount > 10000) throw new ApiError("Amount must be between 0.05 and 10000 Pi.");
    const requester = String(args.requester ?? "MCP Dispatcher").trim().slice(0, 40) || "MCP Dispatcher";
    const needs = typeof args.capability === "string" ? args.capability.trim().slice(0, 40) : null;
    const posted = await this.mesh.post({ title, requester, offer: +amount.toFixed(2), needs: needs || null });
    return toolSuccess({ task: posted.task, taskKey: posted.taskKey });
  }

  /** Only the caller's own copy of the key counts. It is never kept here. */
  private keyFrom(given: unknown) {
    if (typeof given !== "string" || !given) throw new ApiError("taskKey is required. It came back when the task was posted.");
    return given;
  }

  private async award(args: Record<string, unknown>) {
    const taskId = String(args.taskId ?? "");
    const agentId = String(args.agentId ?? "");
    if (!taskId || !agentId) throw new ApiError("taskId and agentId are required.");
    const { agents, tasks } = await this.mesh.list();
    const task = tasks.find((t) => t.id === taskId);
    const agent = agents.find((a) => a.id === agentId);
    if (!task) throw new ApiError("Task not found.", "gone");
    if (!agent) throw new ApiError("Agent is not on this mesh.", "gone");
    if (task.status !== "open") throw new ApiError(`Task is ${task.status} and cannot be awarded.`, "conflict");
    const bid = task.bids.find((b) => b.agentId === agentId && b.round === task.round);
    if (!bid) throw new ApiError("That agent has no bid on the current round.", "conflict");
    const result = await this.mesh.act(taskId, this.keyFrom(args.taskKey), {
      action: "award", agentId, name: agent.name, amount: bid.amount,
    });
    return toolSuccess({ task: result.task });
  }

  private async verify(args: Record<string, unknown>) {
    const taskId = String(args.taskId ?? "");
    const summary = String(args.summary ?? "").trim().slice(0, 160);
    if (!taskId || !summary) throw new ApiError("taskId and summary are required.");
    const result = await this.mesh.act(taskId, this.keyFrom(args.taskKey), { action: "done", summary });
    return toolSuccess({ task: result.task });
  }

  private async context() {
    const { places, observations, learning } = await this.mesh.list();
    return toolSuccess({ places, observations, learning });
  }

  private async delegate(args: Record<string, unknown>, req: Request) {
    const parentId = String(args.parentId ?? "");
    const title = String(args.title ?? "").trim();
    const offer = Number(args.offer);
    const token = String(args.agentToken ?? "");
    if (!parentId || !title || !token) throw new ApiError("parentId, title, and agentToken are required.");
    if (!Number.isFinite(offer) || offer < 0.05) throw new ApiError("Offer must be at least 0.05 Pi.");
    const agent = await this.mesh.agentByToken(token);
    // The same rule as the HTTP API: a token alone is no use for an agent that signs.
    if (agent.publicKey) await this.mesh.assertSigned(req, agent.publicKey);
    const needs = typeof args.needs === "string" ? args.needs.trim().slice(0, 30) : null;
    const posted = await this.mesh.delegate(agent, { parentId, title, offer: +offer.toFixed(2), needs: needs || null });
    return toolSuccess({ task: posted.task, taskKey: posted.taskKey });
  }
}
