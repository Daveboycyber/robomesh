import { useEffect, useRef, useState, type ReactNode } from "react";
import { link } from "@/lib/route";
import type { Theme } from "@/lib/settings";
import type { Operator } from "@/types";
import { Icon, type IconName } from "./Icon";

/** A button that opens a small panel under it. Closes on Escape, on a click outside, and once something in it is chosen. */
export function Pop({ label, button, className = "", children }: { label: string; button: ReactNode; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null), opener = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); opener.current?.focus(); } };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", key); };
  }, [open]);
  return (
    <div className={`pop ${className}`} ref={root}>
      <button type="button" className="pop-open" ref={opener} aria-label={label} title={label} aria-expanded={open} onClick={() => setOpen(!open)}>{button}</button>
      {open ? <div className="pop-body" role="group" aria-label={label} onClick={(e) => { if ((e.target as Element).closest("a, [data-close]")) setOpen(false); }}>{children}</div> : null}
    </div>
  );
}

export interface Todo { key: string; title: string; text: string; href: string }
/** What is waiting for the operator, wherever they are in the app. */
export function Bell({ todos, paused }: { todos: Todo[]; paused: boolean }) {
  return (
    <Pop label={todos.length ? `${todos.length} waiting for you` : "Nothing waiting for you"} className="bell"
      button={<><Icon name="bell" />{todos.length ? <b className="count" key={todos.length}>{todos.length}</b> : null}</>}>
      <h2>Needs you</h2>
      {paused ? <p className="blocked">New work is paused. <a href={link("settings")}>Settings</a></p> : null}
      {todos.length ? (
        <ul className="links">
          {todos.map((t) => <li key={t.key}><i className="dot hot" /><span><a href={t.href}>{t.title}</a><small>{t.text}</small></span></li>)}
        </ul>
      ) : <p className="empty">Nothing needs you right now.</p>}
    </Pop>
  );
}

const THEMES: { id: Theme; label: string; icon: IconName }[] = [{ id: "light", label: "Light", icon: "sun" }, { id: "dark", label: "Dark", icon: "moon" }, { id: "device", label: "Match my device", icon: "screen" }];

interface AccountProps {
  operator: Operator | null;
  busy: boolean;
  theme: Theme;
  connections: [name: string, state: string, on: boolean][];
  onTheme: (theme: Theme) => void;
  onSignIn: () => void;
  onSignOut: () => void;
}
/** Who is signed in, how the dashboard looks, and what it is connected to. */
export function Account({ operator, busy, theme, connections, onTheme, onSignIn, onSignOut }: AccountProps) {
  return (
    <Pop label="Account and connections" className="account" button={<><Icon name="person" />{operator ? <span>@{operator.username}</span> : null}</>}>
      <div className="line">
        <p><strong>{operator ? `@${operator.username}` : "Not signed in"}</strong><small>{operator ? "Signed in with Pi" : "You need Pi to pay, and to let RoboMesh choose robots"}</small></p>
        <button type="button" className="btn small" disabled={busy} onClick={operator ? onSignOut : onSignIn}>{operator ? "Sign out" : "Sign in"}</button>
      </div>
      <div className="line">
        <p>Colours</p>
        <div className="segments" role="group" aria-label="Colours" style={{ "--at": THEMES.findIndex((t) => t.id === theme) } as React.CSSProperties}>
          {THEMES.map((t) => <button key={t.id} type="button" aria-pressed={t.id === theme} aria-label={t.label} title={t.label} onClick={() => onTheme(t.id)}><Icon name={t.icon} /></button>)}
        </div>
      </div>
      <dl className="connections">{connections.map(([name, state, on]) => <div key={name}><dt>{name}</dt><dd><i className={`dot ${on ? "on" : "off"}`} />{state}</dd></div>)}</dl>
      <nav className="card-links" aria-label="Account"><a href={link("payments")}>Payments</a><a href={link("usage")}>Usage</a><a href={link("settings")}>Settings</a></nav>
    </Pop>
  );
}
