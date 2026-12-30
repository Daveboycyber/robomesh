import { useSyncExternalStore } from "react";
import { ago } from "@/lib/ago";
import { roomNeeds } from "@/lib/jobs";
import { roomOf } from "@/lib/rooms";
import { roomWords } from "@/lib/roomWords";
import { link } from "@/lib/route";
import type { Task } from "@/types";
import { STATUS } from "./RoomPanel";

/** The encrypted rooms of this operator's jobs: who is connected, and the last thing said. */
export default function Messages({ tasks }: { tasks: Task[] }) {
  return (
    <table>
      <thead><tr><th>Job</th><th className="wide-only">Connection</th><th>Last message</th></tr></thead>
      <tbody>{tasks.map((t) => <Row key={t.id} task={t} />)}</tbody>
    </table>
  );
}

function Row({ task }: { task: Task }) {
  const room = roomOf(task);
  const state = useSyncExternalStore(room.subscribe, room.read);
  const last = state.view?.messages.at(-1), needs = roomNeeds(state);
  const dot = needs ? "hot" : state.status === "online" ? "on" : "off";
  return (
    <tr>
      <td className="main"><div><i className={`dot ${dot}`} /><span><a href={link("messages", task.id)}>{task.title}</a><small>{needs ?? (state.view?.members.filter((m) => !m.me).map((m) => m.name).join(", ") || "Nobody else is in the room")}</small></span></div></td>
      <td className="wide-only">{STATUS[state.status]}</td>
      <td className="last">{last ? <>{roomWords(last)}<small>{state.names[last.from] ?? "A robot that left"}, {ago(last.at)}</small></> : "Nothing yet"}</td>
    </tr>
  );
}
