import {
  getSharedMesh,
  resetSharedMesh,
  saveSharedMesh,
} from "./_lib/meshStore.mjs";
import { publicError } from "./_lib/payments.mjs";

function parseQuery(req) {
  if (req.query && typeof req.query === "object") return req.query;
  const rawUrl = String(req.url || "");
  const qIdx = rawUrl.indexOf("?");
  if (qIdx === -1) return {};
  return Object.fromEntries(new URLSearchParams(rawUrl.slice(qIdx + 1)));
}

function mergeTaskIntoMesh(serverTasks, incomingTask) {
  const idx = serverTasks.findIndex((t) => t.id === incomingTask.id);
  if (idx === -1) return [incomingTask, ...serverTasks];

  const existing = serverTasks[idx];
  // Never overwrite a verified/settled task on server with an older working/open state.
  if (existing.status === "settled" && incomingTask.status !== "settled") {
    return serverTasks;
  }
  if (
    existing.status === "verified" &&
    (incomingTask.status === "working" || incomingTask.status === "awarded")
  ) {
    return serverTasks;
  }

  // Preserve external agent bids submitted on server if incoming task has same or lower round.
  const incomingKeys = new Set(
    (incomingTask.bids || []).map((b) => `${b.agentId}:${b.round}:${b.amount}`)
  );
  const preservedExternalBids = (existing.bids || []).filter(
    (b) =>
      b.active &&
      b.note === "external bid" &&
      b.round >= (incomingTask.round || 1) &&
      !incomingKeys.has(`${b.agentId}:${b.round}:${b.amount}`)
  );

  const merged = {
    ...incomingTask,
    bids: [...(incomingTask.bids || []), ...preservedExternalBids],
    executionProof: incomingTask.executionProof || existing.executionProof,
  };
  const copy = [...serverTasks];
  copy[idx] = merged;
  return copy;
}

export default async function handler(req, res) {
  try {
    if (req.method === "GET") {
      const mesh = await getSharedMesh();
      const query = parseQuery(req);
      const status = typeof query.status === "string" ? query.status.trim() : "";
      const capability = typeof query.capability === "string" ? query.capability.trim().toLowerCase() : "";

      const matchingTasks = status
        ? mesh.tasks.filter((t) => t.status === status)
        : mesh.tasks;
      const matchingAgents = capability
        ? mesh.agents.filter((a) =>
            (a.capabilities || []).some((c) => c.toLowerCase().includes(capability))
          )
        : mesh.agents;

      res.status(200).json({
        ok: true,
        mesh,
        matchingTasks,
        matchingAgents,
      });
      return;
    }

    if (req.method === "POST") {
      const body = req.body && typeof req.body === "object" ? req.body : {};
      const action = String(body.action || "").trim();

      if (action === "reset") {
        const mesh = await resetSharedMesh();
        res.status(200).json({ ok: true, mesh });
        return;
      }

      const mesh = await getSharedMesh();

      if (action === "upsert_agent" && body.agent && typeof body.agent === "object") {
        const incoming = body.agent;
        if (!incoming.id || !incoming.name) throw new Error("Agent id and name are required.");
        const idx = mesh.agents.findIndex((a) => a.id === incoming.id);
        const agents =
          idx === -1
            ? [...mesh.agents, incoming]
            : mesh.agents.map((a, i) => (i === idx ? { ...a, ...incoming } : a));
        const saved = await saveSharedMesh({ ...mesh, agents });
        res.status(200).json({ ok: true, mesh: saved });
        return;
      }

      if (action === "upsert_task" && body.task && typeof body.task === "object") {
        const incoming = body.task;
        if (!incoming.id || !incoming.title) throw new Error("Task id and title are required.");
        const tasks = mergeTaskIntoMesh(mesh.tasks, incoming);
        const saved = await saveSharedMesh({ ...mesh, tasks });
        res.status(200).json({ ok: true, mesh: saved });
        return;
      }

      if (action === "mark_settled") {
        const taskId = String(body.taskId || "").trim();
        if (!taskId) throw new Error("Task id is required.");
        const target = mesh.tasks.find((t) => t.id === taskId);
        if (!target) {
          res.status(200).json({ ok: true, mesh });
          return;
        }
        const worker = mesh.agents.find((a) => a.id === target.awardedTo);
        const entryId = String(body.intentId || `settle_${taskId}`);
        const tasks = mesh.tasks.map((t) =>
          t.id === taskId
            ? {
                ...t,
                status: "settled",
                txid: body.txid || t.txid,
                settledAt: t.settledAt || Date.now(),
              }
            : t
        );
        const alreadyLogged = mesh.ledger.some(
          (l) => l.id === entryId || (l.taskId === taskId && target.status === "settled")
        );
        const ledger = alreadyLogged
          ? mesh.ledger
          : [
              {
                id: entryId,
                text: `${worker?.name ?? target.awardedTo ?? "Agent"} settled “${target.title}” for ${target.requester}`,
                pi: Number(body.amount ?? target.amount),
                at: Date.now(),
                taskId,
                txid: body.txid,
              },
              ...mesh.ledger,
            ];
        const saved = await saveSharedMesh({ ...mesh, tasks, ledger });
        res.status(200).json({ ok: true, mesh: saved });
        return;
      }

      throw new Error("Unsupported mesh action.");
    }

    res.status(405).json({ ok: false, error: "Method not allowed." });
  } catch (error) {
    res.status(400).json({ ok: false, error: publicError(error) });
  }
}
