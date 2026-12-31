import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Icon } from "./Icon";

export interface Option {
  value: string;
  label: string;
  note?: string;
  picture?: ReactNode;
  /** A few words at the end of the row, with a coloured dot */
  side?: { text: string; dot: "on" | "hot" | "off" };
  /** Options with the same group stay together under its name */
  group?: string;
  /** Shown, but cannot be chosen */
  off?: boolean;
}
interface Props { id: string; label: string; value: string; options: Option[]; onChange: (value: string) => void;
  /** For narrow places: one line for each option, and always a search box */
  slim?: boolean }

/** With more options than this there is a box to search them */
const FEW = 7;
const TALL = 400;

/** A dropdown with pictures, notes, groups and search. By keyboard: arrows, Home, End, typing, Enter, Escape. */
export function Dropdown({ id, label, value, options, onChange, slim }: Props) {
  const list = useId();
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const [words, setWords] = useState("");
  const [place, setPlace] = useState({ up: false, room: TALL });
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const items = useRef<HTMLDivElement>(null);
  const now = options.find((o) => o.value === value) ?? options[0];
  const searching = slim || options.length > FEW;
  const q = words.trim().toLowerCase();
  const shown = options.filter((o) => `${o.label} ${o.note ?? ""}`.toLowerCase().includes(q));
  const can = shown.flatMap((o, i) => (o.off ? [] : [i]));

  useEffect(() => {
    if (!open) return;
    search.current?.focus({ preventScroll: true });
    const away = (e: PointerEvent) => { if (!box.current!.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  useEffect(() => { if (open) items.current!.querySelector(".at")?.scrollIntoView({ block: "nearest" }); }, [open, at, words]);

  function show() {
    // Open upwards when there is more room there
    const r = box.current!.getBoundingClientRect(), bar = document.querySelector(".top")?.getBoundingClientRect().bottom ?? 0;
    const below = window.innerHeight - r.bottom - 20, above = r.top + 14 - bar;
    const up = below < Math.min(TALL, options.length * 56) && above > below;
    setPlace({ up, room: Math.max(220, Math.min(TALL, up ? above : below)) });
    setWords("");
    setAt(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  }
  function close() { setOpen(false); button.current!.focus({ preventScroll: true }); }
  function pick(i: number) {
    if (!shown[i] || shown[i].off) return;
    onChange(shown[i].value);
    close();
  }
  function type(text: string) {
    setWords(text);
    const t = text.trim().toLowerCase();
    setAt(Math.max(0, options.filter((o) => `${o.label} ${o.note ?? ""}`.toLowerCase().includes(t)).findIndex((o) => !o.off)));
  }

  function onKey(e: KeyboardEvent) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!open) {
      if (step || e.key === "Enter" || e.key === " ") { e.preventDefault(); show(); }
      return;
    }
    if (step && can.length) {
      e.preventDefault();
      setAt(step > 0 ? can.find((i) => i > at) ?? can[0] : can.filter((i) => i < at).at(-1) ?? can.at(-1)!);
    } else if ((e.key === "Home" || e.key === "End") && !words && can.length) { e.preventDefault(); setAt(e.key === "Home" ? can[0] : can.at(-1)!); }
    else if (e.key === "Enter" || (e.key === " " && !searching)) { e.preventDefault(); pick(at); }
    else if (e.key === "Escape") { e.preventDefault(); close(); }
    else if (e.key === "Tab") setOpen(false);
    else if (!searching && e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const hit = shown.findIndex((o) => !o.off && o.label.toLowerCase().startsWith(e.key.toLowerCase()));
      if (hit >= 0) setAt(hit);
    }
  }

  const active = open && shown[at] ? `${list}-${at}` : undefined;
  return (
    <div className={`field choice${slim ? " slim" : ""}${open ? " open" : ""}${place.up ? " up" : ""}`} ref={box}>
      <span id={`${id}-label`}>{label}</span>
      <button type="button" id={id} ref={button} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? list : undefined}
        aria-labelledby={`${id}-label ${id}`} aria-activedescendant={searching ? undefined : active} role={searching ? undefined : "combobox"}
        onClick={() => (open ? setOpen(false) : show())} onKeyDown={onKey}>
        {now?.picture}
        <span>{now?.label}{now?.note && !slim ? <small>{now.note}</small> : null}</span>
        <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true"><path d="M4 7.5l6 6 6-6" /></svg>
      </button>
      {open ? (
        <>
          <div className="choice-shade" onClick={() => setOpen(false)} />
          <div className="choice-menu" style={{ maxHeight: place.room }}>
            {searching ? (
              <div className="choice-search">
                <Icon name="search" />
                <input ref={search} role="combobox" aria-label={`Search: ${label}`} aria-expanded="true" aria-controls={list} aria-activedescendant={active} aria-autocomplete="list"
                  value={words} onChange={(e) => type(e.target.value)} onKeyDown={onKey} placeholder={slim ? "Search..." : "Search"} autoComplete="off" />
              </div>
            ) : null}
            <div id={list} ref={items} role="listbox" aria-labelledby={`${id}-label`} className="choice-list">
              {shown.map((o, i) => (
                <div key={o.value} role="presentation">
                  {o.group && o.group !== shown[i - 1]?.group ? <p aria-hidden="true">{o.group}</p> : null}
                  <div id={`${list}-${i}`} role="option" aria-selected={o.value === value} aria-disabled={o.off} title={slim ? o.label : undefined} className={`choice-item${i === at && !o.off ? " at" : ""}`}
                    onPointerMove={() => { if (i !== at && !o.off) setAt(i); }} onClick={() => pick(i)}>
                    {o.picture}
                    <span>{slim ? <b>{o.label}</b> : o.label}{o.note ? <small>{o.note}</small> : null}</span>
                    {o.side ? <em><i className={`dot ${o.side.dot}`} />{o.side.text}</em> : null}
                    <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true" className="tick"><path d="M4 10.5l4 4 8-9" /></svg>
                  </div>
                </div>
              ))}
              {shown.length ? null : <p role="status">Nothing matches “{words.trim()}”.</p>}
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
