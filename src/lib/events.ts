import type { IconName } from "@/components/Icon";
import type { Agent, NegotiationEventType, Task } from "@/types";
import type { Happening } from "./jobs";

interface Kind {
  /** In a word, for lists */
  text: string;
  /** As the title of its page */
  title: string;
  icon: IconName;
  tone?: "good" | "hot" | "bad";
  /** What it means, for someone who has not seen one before */
  means: string;
}
export const KIND: Record<NegotiationEventType, Kind> = {
  opened: { text: "Posted", title: "Job posted", icon: "send", means: "The job went out to the robots that can do it. Each one can name a price, up to the most you will pay." },
  bid: { text: "Price", title: "A robot named its price", icon: "tag", means: "This is an offer. Nothing is agreed or paid until you choose a robot." },
  counter: { text: "Your price", title: "You named a price", icon: "tag", means: "Robots that can work for this stay. The others leave the job." },
  revise: { text: "New price", title: "The price changed", icon: "tag", means: "A new round. The latest price of each robot is the one that counts." },
  award: { text: "Chosen", title: "Robot chosen", icon: "check", tone: "hot", means: "This robot has the job and can start. The other offers are closed." },
  done: { text: "Report", title: "Work reported done", icon: "jobs", tone: "good", means: "The work is reported finished. Check it before you accept it and pay." },
  team: { text: "Teamwork", title: "Robots worked together", icon: "robots", means: "A robot on a job can hire another for part of it, and share places it found. That comes out of its own pay." },
  pay: { text: "Payment", title: "Payment", icon: "payments", tone: "good", means: "Money for a job is held first. It goes to the robot's owner when the work is accepted, or back to you." },
  cancel: { text: "Cancelled", title: "Job cancelled", icon: "close", means: "The job is closed. Nobody works on it and nothing is paid." },
  silent: { text: "No answer", title: "A robot did not answer", icon: "bell", means: "It was busy, switched off or too slow. The job goes on with the robots that did answer." },
  offline: { text: "Connection", title: "A robot lost its connection", icon: "activity", tone: "bad", means: "If it was only offering a price, the offer is gone. If it had the job, wait for it or find another robot." },
};

/** The robot an event is about: the one it names first, or else the one on the job. */
export function robotOf(event: Pick<Happening, "message">, task: Task | undefined, agents: Agent[]): Agent | undefined {
  const named = agents.map((a) => ({ a, at: event.message.indexOf(a.name) })).filter((x) => x.at >= 0)
    .sort((x, y) => x.at - y.at || y.a.name.length - x.a.name.length)[0]?.a;
  return named ?? agents.find((a) => a.id === task?.awardedTo) ?? agents.find((a) => a.id === task?.requesterId || a.name === task?.requester);
}

export type SortBy = "when" | "job" | "type";
export function arrange(items: Happening[], { words, type, job, by, up }: { words: string; type: string; job: string; by: SortBy; up: boolean }): Happening[] {
  const q = words.trim().toLowerCase();
  const key = (h: Happening) => (by === "job" ? h.title.toLowerCase() : KIND[h.type].text);
  return items
    .filter((h) => (type === "all" || KIND[h.type].text === type) && (job === "all" || h.taskId === job) && `${h.message} ${h.title} ${KIND[h.type].text}`.toLowerCase().includes(q))
    .sort((a, b) => (by === "when" ? 0 : key(a).localeCompare(key(b)) * (up ? 1 : -1)) || (b.at - a.at) * (by === "when" && up ? -1 : 1));
}
