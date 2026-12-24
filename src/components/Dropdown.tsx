import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export interface Option { value: string; label: string; note?: string; picture?: ReactNode }
interface Props { id: string; label: string; value: string; options: Option[]; onChange: (value: string) => void }

/** A dropdown that can show pictures and notes. Works by keyboard like the built-in one: arrows, Home, End, letters, Enter, Escape. */
export function Dropdown({ id, label, value, options, onChange }: Props) {
  const list = useId();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [up, setUp] = useState(false);
  const [room, setRoom] = useState(316);
  const box = useRef<HTMLDivElement>(null);
  const items = useRef<HTMLUListElement>(null);
  const typed = useRef({ text: "", when: 0 });
  const chosen = Math.max(0, options.findIndex((o) => o.value === value));
  const now = options[chosen];

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current!.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  useEffect(() => { if (open) items.current!.children[at]?.scrollIntoView({ block: "nearest" }); }, [open, at]);

  function show(i = chosen) {
    // Open upwards when there is more room there. The tab bar covers the bottom of a phone.
    const r = box.current!.getBoundingClientRect(), bar = document.querySelector(".top")?.getBoundingClientRect().bottom ?? 0;
    const below = window.innerHeight - r.bottom - 84, above = r.top + 14 - bar, wanted = Math.min(316, options.length * 53);
    const flip = below < wanted && above > below;
    setUp(flip);
    setRoom(Math.max(160, Math.min(316, flip ? above : below)));
    setAt(i);
    setOpen(true);
  }
  function pick(i: number) { onChange(options[i].value); setOpen(false); }

  function onKey(e: KeyboardEvent) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (step || e.key === "Home" || e.key === "End") {
      e.preventDefault();
      if (!open) return show();
      setAt(step ? Math.min(Math.max(at + step, 0), options.length - 1) : e.key === "Home" ? 0 : options.length - 1);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (open) pick(at); else show();
    } else if (e.key === "Escape" && open) {
      e.preventDefault();
      setOpen(false);
    } else if (e.key === "Tab") {
      setOpen(false);
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const t = typed.current, fresh = e.timeStamp - t.when > 700;
      typed.current = { text: (fresh ? "" : t.text) + e.key.toLowerCase(), when: e.timeStamp };
      const hit = options.findIndex((o) => o.label.toLowerCase().startsWith(typed.current.text));
      if (hit < 0) return;
      if (open) setAt(hit); else show(hit);
    }
  }

  return (
    <div className={`field choice${open ? " open" : ""}${up ? " up" : ""}`} ref={box}>
      <span id={`${id}-label`}>{label}</span>
      <button type="button" id={id} role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={list}
        aria-labelledby={`${id}-label ${id}`} aria-activedescendant={open ? `${list}-${at}` : undefined}
        onClick={() => (open ? setOpen(false) : show())} onKeyDown={onKey}>
        {now?.picture}
        <span>{now?.label}{now?.note ? <small>{now.note}</small> : null}</span>
        <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 7.5l6 6 6-6" /></svg>
      </button>
      <ul id={list} ref={items} role="listbox" aria-labelledby={`${id}-label`} hidden={!open} style={{ maxHeight: room }}>
        {options.map((o, i) => (
          <li key={o.value} id={`${list}-${i}`} role="option" aria-selected={i === chosen} className={i === at ? "at" : ""}
            onPointerMove={() => { if (i !== at) setAt(i); }} onClick={() => pick(i)}>
            {o.picture}
            <span>{o.label}{o.note ? <small>{o.note}</small> : null}</span>
            {i === chosen ? <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 10.5l4 4 8-9" /></svg> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
