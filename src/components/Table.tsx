import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "./Icon";

export interface Filter<F extends string> { id: F; label: string; count: number; dot?: string }

/** Chips that filter a table by state, and a box that filters it by words. "/" jumps to the box. */
export function Filters<F extends string>({ filters, value, onChange, words, onWords, placeholder }: {
  filters: Filter<F>[]; value: F; onChange: (f: F) => void; words: string; onWords: (w: string) => void; placeholder: string;
}) {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey || (e.target as HTMLElement).closest("input, textarea, [role=combobox]")) return;
      e.preventDefault();
      box.current?.focus();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  return (
    <div className="filters">
      <div role="group" aria-label="Show">
        {filters.map((f) => (
          <button key={f.id} type="button" aria-pressed={f.id === value} onClick={() => onChange(f.id)}>
            {f.dot ? <i className={`dot ${f.dot}`} /> : null}{f.label} <span>{f.count}</span>
          </button>
        ))}
      </div>
      <label className="search">
        <Icon name="search" />
        <input ref={box} type="search" value={words} onChange={(e) => onWords(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
        <kbd aria-hidden="true">/</kbd>
      </label>
    </div>
  );
}

/** A screen's title, with its main action beside it. */
export function Head({ title, back, children }: { title: string; back?: { href: string; label: string }; children?: ReactNode }) {
  return (
    <header className="head">
      <div>
        {back ? <a className="back" href={back.href}><Icon name="back" />{back.label}</a> : null}
        <h1>{title}</h1>
      </div>
      {children}
    </header>
  );
}
