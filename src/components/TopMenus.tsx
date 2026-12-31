import { useEffect, useRef, useState, type ReactNode } from "react";
import { link } from "@/lib/route";
import type { Theme } from "@/lib/settings";
import type { Operator } from "@/types";
import { Icon, type IconName } from "./Icon";

/** A button that opens a small panel under it. Closes on Escape, on a click outside, and once something in it is chosen. */
export function Pop({ label, tip, button, className = "", children }: {
  label: string;
  /** A short name that shows under the button while it is pointed at */
  tip?: string; button: ReactNode; className?: string; children: ReactNode;
}) {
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
      <button type="button" className="pop-open tipped" ref={opener} aria-label={label} aria-expanded={open} onClick={() => setOpen(!open)}>{button}{tip && !open ? <span className="tip" aria-hidden="true">{tip}</span> : null}</button>
      {open ? <div className="pop-body" role="group" aria-label={label} onClick={(e) => { if ((e.target as Element).closest("a, [data-close]")) setOpen(false); }}>{children}</div> : null}
    </div>
  );
}

export interface Todo { key: string; title: string; text: string; href: string; icon: IconName }
/** What is waiting for the operator, wherever they are in the app. */
export function Bell({ todos, paused }: { todos: Todo[]; paused: boolean }) {
  return (
    <Pop label={todos.length ? `Your to-dos, ${todos.length} waiting` : "Your to-dos"} tip="Your to-dos" className="bell"
      button={<><Icon name="bell" />{todos.length ? <b className="count" key={todos.length}>{todos.length}</b> : null}</>}>
      <h2>Your to-dos</h2>
      <ul className="todos">
        {paused ? <li><i><Icon name="settings" /></i><p><strong>New work is paused</strong><small>No new jobs and no robots chosen until you turn it back on.</small><a className="btn small" href={link("settings", "limits")}>Settings</a></p></li> : null}
        {todos.map((t) => <li key={t.key}><i><Icon name={t.icon} /></i><p><strong>{t.title}</strong><small>{t.text}</small><a className="btn small" href={t.href}>Open</a></p></li>)}
        {todos.length || paused ? null : <li><i className="calm"><Icon name="check" /></i><p><strong>All done</strong><small>Nothing needs you right now.</small></p></li>}
      </ul>
    </Pop>
  );
}

const THEMES: { id: Theme; label: string; icon: IconName }[] = [{ id: "light", label: "Light", icon: "sun" }, { id: "dark", label: "Dark", icon: "moon" }, { id: "device", label: "Match my device", icon: "screen" }];

interface AccountProps {
  operator: Operator | null;
  busy: boolean;
  theme: Theme;
  /** Pi promised to robots since midnight */
  today: number;
  connections: [name: string, state: string, on: boolean][];
  onTheme: (theme: Theme) => void;
  onSignIn: () => void;
  onSignOut: () => void;
}
/** Who is signed in, and everything about their account in one list. */
export function Account({ operator, busy, theme, today, connections, onTheme, onSignIn, onSignOut }: AccountProps) {
  const [more, setMore] = useState(false);
  const row = (icon: IconName, label: string, href: string, value?: string) => <a className="menu-row" href={href}><Icon name={icon} /><span>{label}</span>{value ? <em>{value}</em> : null}</a>;
  const outside = (icon: IconName, label: string, href: string) => <a className="menu-row" href={href} target="_blank" rel="noreferrer"><Icon name={icon} /><span>{label}</span><Icon name="out" /></a>;
  return (
    <Pop label="Account" tip="Account" className="account" button={<Icon name="person" />}>
      <p className="who-is"><strong>{operator ? `@${operator.username}` : "Not signed in"}</strong><small>{operator ? "Signed in with Pi" : "Sign in with Pi to pay and to claim robots"}</small></p>
      {row("spark", "Given out today", link("usage"), `${+today.toFixed(2)} Pi`)}
      {row("payments", "Payments", link("payments"))}
      {row("person", "Account information", link("settings", "account"))}
      {row("limit", "Spending limits", link("settings", "limits"))}
      {row("robots", "Paired robots", link("settings", "paired"))}
      {row("activity", "Activity", link("activity"))}
      {row("bell", "Notification settings", link("settings", "notifications"))}
      <hr />
      <button type="button" className="menu-row" aria-expanded={more} onClick={() => setMore(!more)}><Icon name="plug" /><span>Connections</span><em>{connections.filter(([, , on]) => on).length} of {connections.length} on</em><Icon name="down" /></button>
      <div className={`fold${more ? " open" : ""}`} inert={!more}><dl className="connections">{connections.map(([name, state, on]) => <div key={name}><dt>{name}</dt><dd><i className={`dot ${on ? "on" : "off"}`} />{state}</dd></div>)}</dl></div>
      <div className="menu-row still">
        <Icon name="contrast" /><span>Theme</span>
        <div className="segments" role="group" aria-label="Theme" style={{ "--at": THEMES.findIndex((t) => t.id === theme) } as React.CSSProperties}>
          {THEMES.map((t) => <button key={t.id} type="button" className="tipped" aria-pressed={t.id === theme} aria-label={t.label} onClick={() => onTheme(t.id)}><Icon name={t.icon} /><span className="tip" aria-hidden="true">{t.label}</span></button>)}
        </div>
      </div>
      <hr />
      {outside("docs", "Docs", "https://robomesh-docs.vercel.app")}
      {outside("knowledge", "Terms and privacy", "/terms/")}
      <hr />
      <button type="button" className="menu-row" data-close disabled={busy} onClick={operator ? onSignOut : onSignIn}><Icon name={operator ? "leave" : "enter"} /><span>{operator ? "Sign out" : "Sign in with Pi"}</span></button>
    </Pop>
  );
}
