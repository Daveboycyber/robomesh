/**
 * What agents do for each other, acted out for simulated ones the way it goes on the shared mesh
 * (server/mesh): the robot that won may hire another for part of the job when the job needs a
 * skill it does not have, tells others where it is working and what it found, and its report is
 * kept for learning. Nothing here is sent anywhere.
 */
import type { Agent, Task } from "@/types";
import { isLive, MIN_PI, says } from "./mesh";
import type { LearningSample, SharedObservation, SharedPlace } from "./sharedMesh";

/** How long a hired robot takes over its part. */
const PART_MS = 6000;
/** The share of the price that goes to the hired robot. */
const SHARE = 0.25;

/**
 * Help a winner may hire. `need` must match the job title or description, and the winner must
 * not already cover `skill`. Otherwise the job is done alone.
 */
const HELP: { skill: string; need: RegExp; title: string; found: string }[] = [
  { skill: "aerial", need: /\b(aerial|drone|from the air|overhead|survey|roof|from above)\b/i, title: "Look over the area from the air", found: "Seen from above: the way is clear" },
  { skill: "inspect", need: /\b(inspect|inspection|check (?:the |for )|damage|quality check)\b/i, title: "Check the finished work up close", found: "No damage found up close" },
  { skill: "scrub", need: /\b(clean|scrub|wash|mop)\b/i, title: "Clear and clean the floor first", found: "The floor is clean and dry" },
  { skill: "package", need: /\b(package|parcel|courier|doorstep)\b/i, title: "Bring over the tools it needs", found: "The path is wide enough for a parcel robot" },
  { skill: "haul", need: /\b(haul|heavy load|truck|bulk)\b/i, title: "Bring over the heavy parts", found: "There is room for a truck to stop here" },
  { skill: "navigate-indoor", need: /\b(indoor route|way in|find the (?:best )?way)\b/i, title: "Find the best way in", found: "The door is open and the way in is clear" },
];

function covers(agent: Agent, skill: string): boolean {
  return agent.capabilities.some((c) => c.toLowerCase().includes(skill));
}

function jobText(task: Task): string {
  return [task.title, task.description, task.needs].filter(Boolean).join(" ");
}

/** Whether this job needs a skill the winner does not already have. */
export function needsHire(task: Task, worker: Agent): { skill: string; title: string; found: string } | null {
  const text = jobText(task);
  for (const help of HELP) {
    if (!help.need.test(text)) continue;
    if (covers(worker, help.skill)) continue;
    return { skill: help.skill, title: help.title, found: help.found };
  }
  return null;
}

/** Call right after a job is awarded. Real agents hire others themselves, through the API. */
export function begin(task: Task, agents: Agent[], now = Date.now()): Task {
  const worker = agents.find((a) => a.id === task.awardedTo);
  if (task.status !== "working" || task.part || !worker || isLive(worker)) return task;
  const at = agents.find((a) => a.id === task.requesterId) ?? worker;
  const where = /\b(?:dock|gate|hall|bay|aisle|room|field|roof|floor|site|lab|warehouse)(?:\s+(?:\d+|[A-Z]))?\b/i.exec(task.title)?.[0];
  const place = { name: where ? where[0].toUpperCase() + where.slice(1) : `${at.name}'s spot`, x: Math.round(at.x), y: Math.round(at.y), at: now, by: worker.name };
  const started: Task = { ...task, place, history: [...task.history, says("team", `${worker.name} shared a place: ${place.name}`, task.round)] };

  const need = needsHire(task, worker);
  if (!need) {
    return {
      ...started,
      history: [...started.history, says("team", `${worker.name} can do this job alone`, task.round)],
    };
  }

  // One level only, never itself, and never for more than the job pays.
  const free = agents.filter((a) => a.status !== "offline" && a.status !== "working" && !isLive(a) && a.id !== worker.id && a.id !== task.requesterId);
  const amount = +(task.amount * SHARE).toFixed(2);
  if (amount < MIN_PI) return started;

  const helper = free.find((a) => covers(a, need.skill));
  if (!helper) {
    return {
      ...started,
      history: [...started.history, says("team", `${worker.name} needed help with ${need.skill}, but no free robot had it`, task.round)],
    };
  }
  return {
    ...started,
    part: { title: need.title, found: need.found, agentId: helper.id, name: helper.name, amount, doneAt: now + PART_MS, state: "working" },
    history: [...started.history, says("team", `${worker.name} hired ${helper.name} for ${amount.toFixed(2)} Pi: ${need.title.toLowerCase()}`, task.round)],
  };
}

/** Finish parts that are due. A hired robot that left is replaced by the one that hired it. */
export function advance(task: Task, agents: Agent[], now: number): Task {
  const { part } = task;
  if (part?.state !== "working") return task;
  const helper = agents.find((a) => a.id === part.agentId);
  if (!helper || helper.status === "offline") {
    const worker = agents.find((a) => a.id === task.awardedTo)?.name ?? "The robot";
    return { ...task, part: { ...part, state: "dropped" }, history: [...task.history, says("team", `${helper?.name ?? "The hired robot"} left, so ${worker} does that part itself`, task.round)] };
  }
  if (now < part.doneAt) return task;
  return { ...task, part: { ...part, state: "done" }, history: [...task.history, says("team", `${helper.name} finished its part and shared: ${part.found}`, task.round)] };
}

/** As on the shared mesh, a job cannot be reported done while part of it is still open. */
export const partOpen = (task: Task) => task.status === "working" && task.part?.state === "working";

export interface Shared { places: SharedPlace[]; observations: SharedObservation[]; learning: LearningSample[] }

/** What simulated robots have shared, newest first, in the same form as the shared mesh sends it. */
export function sharedBy(tasks: Task[]): Shared {
  const out: Shared = { places: [], observations: [], learning: [] };
  for (const t of tasks) {
    const by = t.awardedTo ?? "";
    if (t.place) out.places.push({ id: `pl-${t.id}`, name: t.place.name, x: t.place.x, y: t.place.y, publishedBy: by, at: t.place.at });
    if (t.part?.state === "done") out.observations.push({ id: `ob-${t.id}`, text: t.part.found, placeId: `pl-${t.id}`, publishedBy: t.part.agentId, at: t.part.doneAt });
    if (t.proof?.simulated && t.proof.by === "agent") {
      out.learning.push({ id: `ls-${t.id}`, taskId: t.id, title: t.title, needs: t.needs ?? null, agentId: by, summary: t.proof.summary, telemetry: t.proof.telemetry, digest: "", at: t.proof.at });
    }
  }
  const newest = (a: { at: number }, b: { at: number }) => b.at - a.at;
  // A place shared again under the same name replaces the old one.
  out.places = out.places.sort(newest).filter((p, i, all) => all.findIndex((q) => q.name === p.name) === i);
  out.observations.sort(newest);
  out.learning.sort(newest);
  return out;
}
