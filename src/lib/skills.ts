import type { Option } from "@/components/Dropdown";
import type { Agent } from "@/types";

/** "navigate-indoor" as people would write it */
export const skillName = (skill: string) => (skill.charAt(0).toUpperCase() + skill.slice(1)).replaceAll("-", " ");

/** Every skill as a choice: which of these robots have it, and how many could answer now. The ones nobody has are at the end. */
export function skillChoices(agents: Agent[], current = ""): Option[] {
  const free = (list: Agent[]) => list.filter((a) => a.status === "idle" || a.status === "negotiating").length;
  const side = (n: number): Option["side"] => (n ? { text: `${n} ready`, dot: "on" } : { text: "None ready", dot: "off" });
  const skills = [...new Set([...agents.flatMap((a) => a.capabilities), ...(current ? [current] : [])])].sort();
  return [
    { value: "", label: "Any skill", note: "Ask every robot", side: side(free(agents)) },
    ...skills.map((skill) => {
      const able = agents.filter((a) => a.capabilities.includes(skill));
      return { value: skill, label: skillName(skill), note: able.map((a) => a.name).join(", ") || "No other robot has it", side: side(free(able)) };
    }).sort((a, b) => Number(a.side!.dot === "off") - Number(b.side!.dot === "off")),
  ];
}
