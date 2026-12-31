import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { goTo, link } from "@/lib/route";
import type { Agent, Task } from "@/types";
import { Icon, type IconName } from "./Icon";
import { GROUPS, TOOLS } from "./Sidebar";

interface Found { key: string; label: string; note: string; icon: IconName; run: () => void }
interface Props {
  tasks: Task[];
  agents: Agent[];
  /** The most a job posted from here pays */
  offer: number;
  /** Other people will be able to see it */
  shared: boolean;
  onPost: (title: string) => void;
}

/** Always within reach: type a job to send it to the robots, or find any screen, job or robot. Ctrl K, or Cmd K on a Mac. */
export function Command({ tasks, agents, offer, shared, onPost }: Props) {
  const box = useRef<HTMLInputElement>(null), root = useRef<HTMLDivElement>(null), list = useRef<HTMLUListElement>(null);
  const [words, setWords] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);

  useEffect(() => {
    const key = (e: globalThis.KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") { e.preventDefault(); box.current?.focus(); box.current?.select(); }
    };
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("keydown", key);
    document.addEventListener("pointerdown", away);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", away); };
  }, []);
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: "nearest" }); }, [at]);

  const title = words.trim(), q = title.toLowerCase();
  const go = (href: string) => () => goTo(href);
  const places: Found[] = !open ? [] : [
    { key: "new", label: "New job", note: "Fill in the details", icon: "plus", run: go(link("new")) },
    ...GROUPS.flatMap((g) => g.items.map((i) => ({ key: i.view, label: i.label, note: g.title, icon: i.icon, run: go(link(i.view)) }))),
    ...TOOLS.map((t) => ({ key: t.href, label: t.label, note: "Dev tools, opens the docs", icon: t.icon, run: () => { window.open(t.href, "_blank", "noopener"); } })),
    ...tasks.map((t) => ({ key: `j-${t.id}`, label: t.title, note: "Job", icon: "jobs" as const, run: go(link("jobs", t.id)) })),
    ...agents.map((a) => ({ key: `r-${a.id}`, label: a.name, note: a.role, icon: "robots" as const, run: go(link("map", a.id)) })),
  ];
  const hits = places.filter((f) => `${f.label} ${f.note}`.toLowerCase().includes(q)).slice(0, 8);
  const post: Found[] = open && title.length > 2 ? [{ key: "post", label: `Ask robots: “${title}”`, note: `Up to ${offer.toFixed(2)} Pi${shared ? ", public" : ""}`, icon: "send", run: () => onPost(title) }] : [];
  // One word is more likely a search. A sentence is a job.
  const found = / /.test(title) && !hits.some((h) => h.label.toLowerCase().startsWith(q)) ? [...post, ...hits] : [...hits, ...post];

  function choose(f: Found | undefined) {
    if (!f) return;
    setWords(""); setAt(0); setOpen(false);
    box.current?.blur();
    f.run();
  }
  function onKey(e: KeyboardEvent) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step && found.length) { e.preventDefault(); setOpen(true); setAt((at + step + found.length) % found.length); }
    else if (e.key === "Enter") { e.preventDefault(); choose(found[at]); }
    else if (e.key === "Escape") { setOpen(false); box.current?.blur(); }
  }
  return (
    <div className={`command${open ? " open" : ""}`} ref={root}>
      {open ? (
        <ul id="found" role="listbox" aria-label="Results" ref={list}>
          {found.map((f, i) => (
            <li key={f.key} id={`found-${i}`} role="option" aria-selected={i === at} onPointerMove={() => { if (i !== at) setAt(i); }} onClick={() => choose(f)}>
              <Icon name={f.icon} /><span>{f.label}</span><small>{f.note}</small>
            </li>
          ))}
          {found.length ? null : <li className="none">Nothing matches.</li>}
        </ul>
      ) : null}
      <div className="command-box">
        <Icon name="spark" />
        <input ref={box} role="combobox" aria-expanded={open} aria-controls="found" aria-activedescendant={open && found[at] ? `found-${at}` : undefined}
          aria-label="Give robots a job, or find anything" placeholder="Give robots a job, or find anything" autoComplete="off" maxLength={80}
          value={words} onFocus={() => setOpen(true)} onChange={(e) => { setWords(e.target.value); setAt(0); setOpen(true); }} onKeyDown={onKey} />
        <kbd aria-hidden="true">Ctrl K</kbd>
        <button type="button" aria-label="Go" disabled={!title} onClick={() => choose(found[at])}><Icon name="send" /></button>
      </div>
    </div>
  );
}
