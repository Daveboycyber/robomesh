import { useState } from "react";
import type { Group, JobRow } from "@/lib/jobs";
import { link } from "@/lib/route";
import { Progress } from "./Progress";
import { RobotPic } from "./RobotPic";
import { Filters } from "./Table";

const DOT: Record<Group, string> = { yours: "hot", active: "on", done: "off" };

export function JobTable({ rows }: { rows: JobRow[] }) {
  const [group, setGroup] = useState<Group | "all">("all");
  const [words, setWords] = useState("");
  const count = (g: Group) => rows.filter((r) => r.group === g).length;
  const q = words.trim().toLowerCase();
  const shown = rows.filter((r) => (group === "all" || r.group === group) && `${r.task.title} ${r.robot?.name ?? ""} ${r.state}`.toLowerCase().includes(q));
  if (!rows.length) return <p className="empty">No jobs yet. Post one, or follow the practice job to see how it works.</p>;
  return (
    <>
      <Filters placeholder="Filter jobs" words={words} onWords={setWords} value={group} onChange={setGroup} filters={[
        { id: "all", label: "All", count: rows.length },
        { id: "yours", label: "Needs you", count: count("yours"), dot: "hot" },
        { id: "active", label: "In progress", count: count("active"), dot: "on" },
        { id: "done", label: "Finished", count: count("done"), dot: "off" },
      ]} />
      <table>
        <thead><tr><th>Job</th><th className="wide-only">Robot</th><th className="wide-only">Progress</th><th className="num">Price</th></tr></thead>
        <tbody>
          {shown.map(({ task, group: g, state, text, robot }, i) => (
            <tr key={task.id} className={g} style={{ "--i": Math.min(i, 10) } as React.CSSProperties}>
              <td className="main"><div><i className={`dot ${DOT[g]}`} /><span><a href={link("jobs", task.id)}>{task.title}</a><small>{text}</small></span></div></td>
              <td className="wide-only"><span className="who">{robot ? <><RobotPic agent={robot} size={36} />{robot.name}</> : <span className="soft">Not chosen</span>}</span></td>
              <td className="wide-only"><Progress task={task} /><small>{state}</small></td>
              <td className="num">{task.amount.toFixed(2)} Pi</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="foot">{shown.length ? <>Showing <b>{shown.length}</b> of <b>{rows.length}</b> jobs</> : "No job matches. Clear the filter to see them all."}</p>
    </>
  );
}
