import type { Agent } from "@/types";

/** "navigate-indoor" as people would write it */
export const skillName = (skill: string) => (skill.charAt(0).toUpperCase() + skill.slice(1)).replaceAll("-", " ");

/** Every skill on the mesh as dropdown choices, with how many of these agents have it. */
export function skillChoices(agents: Agent[], any: string, current = "") {
  const skills = [...new Set([...agents.flatMap((a) => a.capabilities), ...(current ? [current] : [])])].sort();
  return [
    { value: "", label: any },
    ...skills.map((skill) => {
      const n = agents.filter((a) => a.capabilities.includes(skill)).length;
      return { value: skill, label: skillName(skill), note: n === 0 ? "No robot has it" : n === 1 ? "1 robot" : `${n} robots` };
    }),
  ];
}
