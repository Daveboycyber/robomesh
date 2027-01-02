import { FormEvent, useState, useSyncExternalStore } from "react";
import { roomWords } from "@/lib/roomWords";
import { roomOf, type RoomLike, type RoomState } from "@/lib/rooms";
import type { RoomMember } from "../../comms/client/link.mjs";
import type { Task } from "@/types";

export const STATUS: Record<RoomState["status"], string> = {
  connecting: "Connecting", online: "Connected", waiting: "Waiting for the robot", offline: "No connection", closed: "Closed", elsewhere: "Open in another tab",
};
const time = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

/** The encrypted room of one job: who is in it, what was said, and whether the code was checked. */
export default function RoomPanel({ task }: { task: Task }) {
  const room = roomOf(task);
  const { status, problem, view, server, names, reviewer, trouble, simulated, simCodes } = useSyncExternalStore(room.subscribe, room.read);
  const [text, setText] = useState("");
  const [picking, setPicking] = useState<Set<string> | null>(null);

  const robots = view?.members.filter((m) => !m.me) ?? [];
  const asking = status === "closed" ? [] : server?.room.members.filter((m) => m.state === "waiting") ?? [];
  const unpaired = robots.filter((m) => !m.paired);
  const open = !!view?.joined && !view.closed && status !== "closed";
  // A robot on the move sends its position again and again. Show where it is now, not every step.
  const all = view?.messages ?? [];
  const shown = picking ? all : all.filter((m, i) => m.kind !== "location" || all[i + 1]?.kind !== "location" || all[i + 1].from !== m.from);

  function say(e: FormEvent) {
    e.preventDefault();
    if (text.trim() && room.say(text.trim())) setText("");
  }
  function download() {
    const file = room.bundle(view!.messages.filter((m) => picking!.has(m.id)));
    if (!file) return;
    const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(file), download: `robomesh-dispute-${task.shared!.id}.json` });
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
    setPicking(null);
  }

  return (
    <section className="room" aria-label={simulated ? "Practice room" : "Encrypted room"}>
      <header>
        <h4>{simulated ? "Practice room" : "Encrypted room"}</h4>
        <span className={`state ${status}`} role="status">{STATUS[status]}</span>
      </header>
      {simulated ? <span className="sim-flag">Simulated. No real robot is here, and nothing is encrypted or sent.</span> : null}
      <p className="hint">
        {status === "elsewhere" ? "This room is open in another tab. Close that tab to use it here."
          : status === "closed" ? `Closed: ${problem ?? "the job is over."}${!view?.messages.length ? "" : simulated ? " The messages are gone when you reload the page." : " The messages are kept in this browser only."}`
          : status === "offline" ? `${problem ?? "The relay cannot be reached."} The robot carries on with its job. What you write is sent when the connection is back.`
          : simulated ? "This is how the encrypted room works with a connected robot." : "Only you and the robots on this job can read it. RoboMesh cannot."}
      </p>

      {robots.length ? (
        <ul className="room-members">
          {robots.map((m) => (
            <li key={m.id}>
              <strong>{m.name}</strong>
              <span className={`state${m.paired ? " paired" : ""}`}>{m.paired ? "Paired" : "Not paired"}</span>
              {m.role === "helper" && open ? <button type="button" className="btn small plain" onClick={() => void room.decide(m.id, "remove")}>Take out</button> : null}
            </li>
          ))}
        </ul>
      ) : open ? <p className="hint">The robot has not joined yet.</p> : null}

      {asking.map((m) => (
        <div className="pay" key={m.id}>
          <p>
            <strong>{m.name} wants to join</strong>
            <span>The robot on this job hired it as a helper. It can read messages from the moment you let it in, not earlier ones.</span>
          </p>
          <div className="task-actions">
            <button type="button" className="btn small" onClick={() => void room.decide(m.id, "accept")}>Let it in</button>
            <button type="button" className="btn small plain" onClick={() => void room.decide(m.id, "refuse")}>Refuse</button>
          </div>
        </div>
      ))}

      {open ? unpaired.map((m) => <PairForm key={m.id} member={m} room={room} shown={simCodes?.[m.id]} />) : null}

      {view?.messages.length ? (
        <ol className="room-log" aria-label="Messages" tabIndex={0} ref={(list) => { if (list && !picking) list.scrollTop = list.scrollHeight; }}>
          {shown.map((m) => (
            <li key={m.id} className={names[m.from] === "You" ? "mine" : ""}>
              {picking ? (
                <input type="checkbox" aria-label={`Show the reviewer: ${roomWords(m)}`} checked={picking.has(m.id)} onChange={() => {
                  const next = new Set(picking);
                  if (!next.delete(m.id)) next.add(m.id);
                  setPicking(next);
                }} />
              ) : null}
              <p>{roomWords(m)}<small>{names[m.from] ?? "A robot that left"}, {time(m.at)}</small></p>
            </li>
          ))}
        </ol>
      ) : null}
      {view?.queued && open ? <p className="hint">{view.queued === 1 ? "One message is" : `${view.queued} messages are`} waiting to be sent.</p> : null}
      <p className="field-error" role="alert">{trouble}</p>

      {open && robots.length ? (
        <form onSubmit={say} className="room-say">
          <label className="field">
            Tell the robot
            <input value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} placeholder="Leave it by the left door" />
          </label>
          <button type="submit" className="btn" disabled={!text.trim()}>Send</button>
          <p className="hint">Not an emergency stop: a message can arrive late or not at all. Use the stop button on the robot.</p>
        </form>
      ) : null}

      {view?.messages.length && reviewer && status !== "elsewhere" ? (
        picking ? (
          <div className="task-actions">
            <button type="button" className="btn small" disabled={!picking.size} onClick={download}>Save file with {picking.size}</button>
            <button type="button" className="btn small plain" onClick={() => setPicking(null)}>Cancel</button>
          </div>
        ) : <button type="button" className="link" onClick={() => setPicking(new Set())}>Save messages for a dispute</button>
      ) : null}
    </section>
  );
}

function PairForm({ member, room, shown }: { member: RoomMember; room: RoomLike; /** sim-room: what the robot's screen would show */ shown?: string }) {
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  function submit(e: FormEvent) {
    e.preventDefault();
    if (room.pair(member.id, code)) { setSent(true); setCode(""); }
  }
  return (
    <form className="pay" onSubmit={submit} noValidate>
      <p>
        <strong>Pair with {member.name}</strong>
        <span>Until then its location, map, camera and cargo details stay on the robot. Get the code from the robot's screen or its owner, by phone or in person. Do not accept one sent through RoboMesh.</span>
      </p>
      {shown ? <p className="hint">{member.name}'s screen shows <button type="button" className="link" onClick={() => setCode(shown)}>{shown}</button></p> : null}
      <label className="field">
        Pairing code
        <input value={code} onChange={(e) => { setCode(e.target.value); setSent(false); }} maxLength={40} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="ABCDE-FGHJK-LMNPQ-RSTUV" />
      </label>
      <button type="submit" className="btn small primary" disabled={!code.trim()}>Pair</button>
      {sent ? <p className="hint" role="status">Checking the code with {member.name}…</p> : null}
    </form>
  );
}
