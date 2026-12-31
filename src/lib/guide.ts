import type { Agent, Task } from "@/types";
import { isLive, isOpen } from "./mesh";
import { partOpen } from "./teamwork";
import type { SharedTask } from "./sharedMesh";

export interface Guide {
  /** One sentence: where this job is, and what to do about it */
  text: string;
  /** The operator has something to decide */
  yours: boolean;
}

const say = (text: string, yours = false): Guide => ({ text, yours });

/** What is happening with a job, and whether it is waiting for the person using the app. */
export function guide(task: Task, agents: Agent[], held?: SharedTask): Guide {
  const worker = agents.find((a) => a.id === task.awardedTo);
  const name = worker?.name ?? "The robot";
  const bids = task.bids.filter((b) => b.active).length;

  if (held?.escrow && held.status === "disputed") return say(held.dispute?.answer ? "RoboMesh is deciding your dispute." : `Waiting for ${name} to answer your dispute.`);
  if (held?.escrow && held.status === "settled") return say("Finished. The robot's owner has been paid.");
  if (held?.escrow && held.status === "refunded") return say("Finished. Your money goes back to you.");
  if (held?.escrow && held.status === "verified") return say("Your money is held. Accept the work, or dispute it.", true);

  if (task.status === "cancelled") return say("You cancelled this job.");
  if (task.status === "refunded" || task.settlement?.state === "refunded") return say("Finished. You rejected the work and got your money back.");
  if (task.status === "settled") return say(`Finished. ${name} did the job for ${task.amount.toFixed(2)} Pi.`);
  const auto = held?.auto;
  if (isOpen(task) && auto && !auto.stopped && held.status === "open") {
    return auto.pick ? say(`RoboMesh picked ${auto.pick.name} for ${auto.pick.amount.toFixed(2)} Pi. Approve it, or have another picked.`, true)
      : say("RoboMesh is choosing a robot. You approve it before it starts.");
  }
  if (isOpen(task)) {
    if (task.waiting?.length) return say(bids ? "More prices are coming in. Wait a moment, or choose now." : "Asking robots for a price.");
    if (!bids) return say("Nobody is offering to do this. Ask again, or cancel it.", true);
    return say(bids === 1 ? "One robot named a price. Choose it, or ask for less." : `${bids} robots named a price. Choose one.`, true);
  }
  if (task.status === "working" && auto && held.status === "working") {
    if (auto.stalled) return say(`${name} ${auto.stalled.reason === "late" ? "has run out of time" : "stopped answering"}. Make sure it has stopped before another is sent.`, true);
    if (!worker || worker.status === "offline") return say(`${name} lost its connection. RoboMesh is giving it a moment to come back.`);
  }
  if (task.status === "working") {
    if (!worker || worker.status === "offline") return say(`${name} lost its connection. Wait, or ask other robots.`, true);
    if (partOpen(task)) return say(`${name} hired ${agents.find((a) => a.id === task.part!.agentId)?.name ?? "another robot"} for part of the job. Waiting for it to finish.`);
    return isLive(worker) ? say(`${name} is working. Its report will appear here.`) : say(`${name} has the job. Ask for its report.`, true);
  }
  if (task.settlement?.state === "held") return say("The money is set aside. Accept the work, or reject it.", true);
  return say(`${name} says it is done. Check the report, then pay.`, true);
}
