import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { goTo, link } from "@/lib/route";
import type { Agent, Task } from "@/types";
import { Icon, type IconName } from "./Icon";
import { GROUPS } from "./Sidebar";

interface Found { href: string; label: string; note: string; icon: IconName }

/** Jump to any screen, job or robot by typing. Opens with Ctrl K, or Cmd K on a Mac. */
export function QuickFind({ open, onOpen, tasks, agents }: { open: boolean; onOpen: (open: boolean) => void; tasks: Task[]; agents: Agent[] }) {
  const box = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [words, setWords] = useState("");
  const [at, setAt] = useState(0);

  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); onOpen(!open); }
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, [open, onOpen]);
  useEffect(() => {
    if (open) { setWords(""); setAt(0); box.current!.showModal(); } else box.current!.close();
  }, [open]);
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: "nearest" }); }, [at]);

  const q = words.trim().toLowerCase();
  const all: Found[] = !open ? [] : [
    { href: link("new"), label: "New job", note: "Post a job", icon: "plus" },
    ...GROUPS.flatMap((g) => g.items.map((i) => ({ href: link(i.view), label: i.label, note: g.title, icon: i.icon }))),
    ...tasks.map((t) => ({ href: link("jobs", t.id), label: t.title, note: "Job", icon: "jobs" as const })),
    ...agents.map((a) => ({ href: link("robots", a.id), label: a.name, note: a.role, icon: "robots" as const })),
  ];
  const found = all.filter((f) => `${f.label} ${f.note}`.toLowerCase().includes(q)).slice(0, 30);

  function onKey(e: KeyboardEvent) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && found.length) { e.preventDefault(); setAt((at + step + found.length) % found.length); }
    else if (e.key === "Enter" && found[at]) { e.preventDefault(); goTo(found[at].href); onOpen(false); }
  }
  return (
    <dialog ref={box} className="find" aria-label="Find a screen, job or robot" onClose={() => onOpen(false)} onClick={(e) => { if (e.target === box.current) onOpen(false); }}>
      <div className="find-box">
        <Icon name="search" />
        <input role="combobox" aria-expanded="true" aria-controls="found" aria-activedescendant={found[at] ? `found-${at}` : undefined} aria-label="Find a screen, job or robot"
          value={words} onChange={(e) => { setWords(e.target.value); setAt(0); }} onKeyDown={onKey} placeholder="Find a screen, job or robot" autoComplete="off" />
      </div>
      <ul id="found" role="listbox" aria-label="Results" ref={list}>
        {found.map((f, i) => (
          <li key={f.href} id={`found-${i}`} role="option" aria-selected={i === at} onPointerMove={() => { if (i !== at) setAt(i); }}
            onClick={() => { goTo(f.href); onOpen(false); }}>
            <Icon name={f.icon} /><span>{f.label}</span><small>{f.note}</small>
          </li>
        ))}
      </ul>
      {!open || found.length ? null : <p className="empty">Nothing matches.</p>}
    </dialog>
  );
}
