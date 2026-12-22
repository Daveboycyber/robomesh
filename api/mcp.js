import crypto from "node:crypto";
import {
  canonicalWorkPayload,
  computeProofDigest,
  getSharedMesh,
  saveSharedMesh,
  verifyEd25519Signature,
} from "./_lib/meshStore.mjs";
import { cleanId, normalizePiAmount, publicError } from "./_lib/payments.mjs";

const PROTOCOL_VERSION = "2024-11-05";
const SERVER_INFO = {
  name: "robomesh-mcp",
  version: "0.1.0",
};

const TOOLS = [
  {
    name: "discover_robots",
    description:
      "Discover registered robots and AI agents on the RoboMesh network, optionally filtered by capability or status.",
    inputSchema: {
      type: "object",
      properties: {
        capability: {
          type: "string",
          description: "Capability substring filter (e.g. 'om1', 'lidar', 'aerial', 'pallet').",
        },
        status: {
          type: "string",
          enum: ["idle", "negotiating", "working", "offline"],
          description: "Optional agent status filter.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "broadcast_task",
    description:
      "Broadcast a new physical or AI task with a Pi (π) budget ceiling onto the shared RoboMesh.",
    inputSchema: {
      type: "object",
      required: ["title", "amount"],
      properties: {
        title: {
          type: "string",
          description: "Short mission objective (1-80 characters).",
        },
        amount: {
          type: "number",
          description: "Budget ceiling in Pi (π), positive up to 10000.",
        },
        description: {
          type: "string",
          description: "Optional mission details or constraints.",
        },
        requester: {
          type: "string",
          description: "Requester name or agent label (defaults to 'MCP Dispatcher').",
        },
        requesterId: {
          type: "string",
          description: "Optional requester agent ID.",
        },
        capability: {
          type: "string",
          description: "Optional preferred capability tag when selecting initial simulated bidders.",
        },
        simulateBids: {
          type: "boolean",
          description: "If true, seed initial simulated bids from matching local agents.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: "award_bid",
    description:
      "Award an open or negotiating RoboMesh task to a specific bidding robot/agent, moving it to 'working'.",
    inputSchema: {
      type: "object",
      required: ["taskId", "agentId"],
      properties: {
        taskId: { type: "string", description: "Target task ID." },
        agentId: { type: "string", description: "Winning robot/agent ID." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "verify_execution",
    description:
      "Attest and verify completed work for an awarded task, generating a SHA-256 proofDigest and unlocking Pi settlement.",
    inputSchema: {
      type: "object",
      required: ["taskId", "summary"],
      properties: {
        taskId: { type: "string", description: "Target task ID in 'working' or 'awarded' status." },
        summary: { type: "string", description: "Execution completion summary." },
        telemetry: { type: "string", description: "Optional sensor/telemetry readings." },
        outputHash: { type: "string", description: "Optional hash of output artifact." },
        signature: {
          type: "string",
          description: "Optional base64 Ed25519 signature over canonicalWorkPayload.",
        },
        operatorAttest: {
          type: "boolean",
          description: "Set true when an operator/dispatcher attests execution without a machine signature.",
        },
      },
      additionalProperties: false,
    },
  },
];

function jsonRpcResult(id, result) {
  return { jsonrpc: "2.0", id: id ?? null, result };
}

function jsonRpcError(id, code, message, data) {
  return {
    jsonrpc: "2.0",
    id: id ?? null,
    error: {
      code,
      message,
      ...(data !== undefined ? { data } : {}),
    },
  };
}

function toolSuccess(payload) {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    structuredContent: payload,
  };
}

function toolFailure(message) {
  return {
    content: [{ type: "text", text: message }],
    isError: true,
  };
}

async function handleDiscoverRobots(args = {}) {
  const mesh = await getSharedMesh();
  const cap = typeof args.capability === "string" ? args.capability.trim().toLowerCase() : "";
  const status = typeof args.status === "string" ? args.status.trim().toLowerCase() : "";

  const agents = mesh.agents.filter((a) => {
    if (status && String(a.status || "").toLowerCase() !== status) return false;
    if (cap && !(a.capabilities || []).some((c) => c.toLowerCase().includes(cap))) return false;
    return true;
  });

  return toolSuccess({
    count: agents.length,
    agents: agents.map((a) => ({
      id: a.id,
      name: a.name,
      maker: a.maker,
      role: a.role,
      capabilities: a.capabilities,
      status: a.status,
      reputation: a.reputation,
      source: a.source || "seed",
      identityVerified: Boolean(a.identityVerified),
      ...(a.keyFingerprint ? { keyFingerprint: a.keyFingerprint } : {}),
    })),
  });
}

async function handleBroadcastTask(args = {}) {
  const title = String(args.title || "").trim().slice(0, 80);
  if (!title) throw new Error("Task title is required.");
  const amount = Number(normalizePiAmount(args.amount));
  const description =
    typeof args.description === "string" ? args.description.trim().slice(0, 240) : undefined;
  const requester = String(args.requester || "MCP Dispatcher").trim().slice(0, 48);
  const requesterId =
    typeof args.requesterId === "string" && args.requesterId.trim()
      ? args.requesterId.trim().slice(0, 64)
      : undefined;

  const mesh = await getSharedMesh();
  const now = Date.now();
  const taskId = `t_${crypto.randomBytes(4).toString("hex")}`;

  let bids = [];
  const history = [
    {
      id: `h_${crypto.randomBytes(3).toString("hex")}`,
      at: now,
      type: "opened",
      message: `Task opened at ${amount.toFixed(2)} π by ${requester}`,
      round: 1,
    },
  ];

  if (args.simulateBids === true) {
    const cap = typeof args.capability === "string" ? args.capability.trim().toLowerCase() : "";
    const pool = mesh.agents.filter((a) => a.id !== requesterId && a.status !== "offline");
    const preferred = cap
      ? pool.filter((a) => (a.capabilities || []).some((c) => c.toLowerCase().includes(cap)))
      : pool;
    const candidates = (preferred.length ? preferred : pool).slice(0, 3);
    bids = candidates.map((a, i) => ({
      agentId: a.id,
      amount: Math.max(0.05, Number((amount * (0.72 + i * 0.1)).toFixed(2))),
      eta: `${3 + i * 3} min`,
      round: 1,
      active: true,
      note: "initial",
    }));
    for (const b of bids) {
      const name = mesh.agents.find((x) => x.id === b.agentId)?.name ?? b.agentId;
      history.push({
        id: `h_${crypto.randomBytes(3).toString("hex")}`,
        at: now,
        type: "bid",
        message: `${name} bid ${b.amount.toFixed(2)} π · ${b.eta}`,
        round: 1,
      });
    }
  }

  const task = {
    id: taskId,
    title,
    ...(description ? { description } : {}),
    requester,
    ...(requesterId ? { requesterId } : {}),
    amount,
    status: "open",
    bids,
    round: 1,
    history,
    createdAt: now,
  };

  await saveSharedMesh({
    ...mesh,
    tasks: [task, ...mesh.tasks],
  });

  return toolSuccess({ task });
}

async function handleAwardBid(args = {}) {
  const taskId = cleanId(args.taskId, "Task");
  const agentId = cleanId(args.agentId, "Agent");

  const mesh = await getSharedMesh();
  const taskIndex = mesh.tasks.findIndex((t) => t.id === taskId);
  if (taskIndex === -1) throw new Error("Task not found.");
  const task = mesh.tasks[taskIndex];
  if (task.status !== "open" && task.status !== "negotiating") {
    throw new Error(`Task is ${task.status} and cannot be awarded.`);
  }

  const agent = mesh.agents.find((a) => a.id === agentId);
  if (!agent) throw new Error("Agent is not registered on this mesh.");

  const activeBid = (task.bids || []).find((b) => b.agentId === agentId && b.active);
  const finalAmount = activeBid ? Number(activeBid.amount) : Number(task.amount);

  const updatedTask = {
    ...task,
    status: "working",
    awardedTo: agentId,
    amount: finalAmount,
    bids: (task.bids || []).map((b) => ({ ...b, active: false })),
    history: [
      ...(task.history || []),
      {
        id: `h_${crypto.randomBytes(3).toString("hex")}`,
        at: Date.now(),
        type: "award",
        message: `Awarded to ${agent.name} at ${finalAmount.toFixed(2)} π (MCP)`,
        round: task.round,
      },
    ],
  };

  const tasks = [...mesh.tasks];
  tasks[taskIndex] = updatedTask;
  await saveSharedMesh({ ...mesh, tasks });

  return toolSuccess({ task: updatedTask });
}

async function handleVerifyExecution(args = {}) {
  const taskId = cleanId(args.taskId, "Task");
  const summary = String(args.summary || "").trim().slice(0, 160);
  const telemetry = typeof args.telemetry === "string" ? args.telemetry.trim().slice(0, 200) : "";
  const outputHash = typeof args.outputHash === "string" ? args.outputHash.trim().slice(0, 128) : "";
  const signature = typeof args.signature === "string" ? args.signature.trim() : "";
  if (!summary) throw new Error("Completion summary is required.");

  const mesh = await getSharedMesh();
  const taskIndex = mesh.tasks.findIndex((t) => t.id === taskId);
  if (taskIndex === -1) throw new Error("Task not found.");
  const task = mesh.tasks[taskIndex];
  if (task.status !== "working" && task.status !== "awarded") {
    throw new Error(`Task is ${task.status}; execution proof is only accepted while working.`);
  }
  if (!task.awardedTo) throw new Error("Task has no awarded agent.");

  const worker = mesh.agents.find((a) => a.id === task.awardedTo);
  let signatureVerified = false;
  if (signature) {
    if (!worker?.publicKey) {
      throw new Error("Awarded worker has no registered Ed25519 publicKey.");
    }
    const payload = canonicalWorkPayload({
      taskId,
      agentId: task.awardedTo,
      summary,
      telemetry,
      outputHash,
    });
    if (!verifyEd25519Signature(worker.publicKey, payload, signature)) {
      throw new Error("Invalid Ed25519 execution proof signature.");
    }
    signatureVerified = true;
  } else if (worker?.source === "external" && worker?.publicKey && args.operatorAttest !== true) {
    throw new Error(
      "External Ed25519 worker requires a valid signature or operatorAttest: true."
    );
  }

  const verifiedAt = Date.now();
  const proofDigest = computeProofDigest({
    taskId,
    agentId: task.awardedTo,
    summary,
    telemetry,
    outputHash,
    verifiedAt,
  });

  const executionProof = {
    agentId: task.awardedTo,
    summary,
    ...(telemetry ? { telemetry } : {}),
    ...(outputHash ? { outputHash } : {}),
    proofDigest,
    verifiedAt,
    source: signatureVerified ? "external" : "operator",
    ...(signatureVerified
      ? {
          signature,
          signatureVerified: true,
          ...(worker?.keyFingerprint ? { keyFingerprint: worker.keyFingerprint } : {}),
        }
      : {}),
  };

  const updatedTask = {
    ...task,
    status: "verified",
    executionProof,
    history: [
      ...(task.history || []),
      {
        id: `h_${crypto.randomBytes(3).toString("hex")}`,
        at: verifiedAt,
        type: "attest",
        message: `Execution verified (${proofDigest.slice(0, 10)}…${signatureVerified ? ", Ed25519 signed" : ", MCP"}): ${summary}`,
        round: task.round,
      },
    ],
  };

  const tasks = [...mesh.tasks];
  tasks[taskIndex] = updatedTask;
  await saveSharedMesh({ ...mesh, tasks });

  return toolSuccess({ task: updatedTask, executionProof });
}

async function callTool(name, args) {
  switch (name) {
    case "discover_robots":
      return handleDiscoverRobots(args);
    case "broadcast_task":
      return handleBroadcastTask(args);
    case "award_bid":
      return handleAwardBid(args);
    case "verify_execution":
      return handleVerifyExecution(args);
    default:
      return null;
  }
}

export default async function handler(req, res) {
  if (req.method === "GET") {
    res.status(200).json({
      ok: true,
      protocolVersion: PROTOCOL_VERSION,
      serverInfo: SERVER_INFO,
      tools: TOOLS.map((t) => t.name),
    });
    return;
  }

  if (req.method !== "POST") {
    res.status(405).json({ ok: false, error: "Method not allowed." });
    return;
  }

  const body = req.body;
  if (!body || typeof body !== "object" || body.jsonrpc !== "2.0" || typeof body.method !== "string") {
    res.status(400).json(jsonRpcError(body?.id, -32600, "Invalid JSON-RPC 2.0 request."));
    return;
  }

  const { id, method, params } = body;

  try {
    if (method === "initialize") {
      res.status(200).json(
        jsonRpcResult(id, {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        })
      );
      return;
    }

    if (method === "notifications/initialized" || method === "ping") {
      res.status(200).json(jsonRpcResult(id, {}));
      return;
    }

    if (method === "tools/list") {
      res.status(200).json(jsonRpcResult(id, { tools: TOOLS }));
      return;
    }

    if (method === "tools/call") {
      const toolName = params?.name;
      const toolArgs = params?.arguments && typeof params.arguments === "object" ? params.arguments : {};
      if (typeof toolName !== "string" || !toolName) {
        res.status(400).json(jsonRpcError(id, -32602, "Tool name is required."));
        return;
      }

      const known = TOOLS.some((t) => t.name === toolName);
      if (!known) {
        res.status(404).json(jsonRpcError(id, -32601, `Unknown tool: ${toolName}`));
        return;
      }

      try {
        const result = await callTool(toolName, toolArgs);
        res.status(200).json(jsonRpcResult(id, result));
      } catch (toolErr) {
        res.status(200).json(jsonRpcResult(id, toolFailure(publicError(toolErr))));
      }
      return;
    }

    res.status(404).json(jsonRpcError(id, -32601, `Method not found: ${method}`));
  } catch (error) {
    res.status(500).json(jsonRpcError(id, -32603, publicError(error)));
  }
}
