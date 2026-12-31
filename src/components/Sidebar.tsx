import { useLayoutEffect, useRef, useState } from "react";
import { link, type View } from "@/lib/route";
import { Icon, type IconName } from "./Icon";

export const GROUPS: { title: string; items: { view: View; label: string; icon: IconName }[] }[] = [
  { title: "Operate", items: [
    { view: "map", label: "Live map", icon: "map" },
    { view: "jobs", label: "Jobs", icon: "jobs" },
    { view: "robots", label: "Robots and agents", icon: "robots" },
  ] },
  { title: "Communicate", items: [{ view: "messages", label: "Messages", icon: "messages" }] },
  { title: "Monitor", items: [
    { view: "activity", label: "Activity", icon: "activity" },
    { view: "knowledge", label: "Shared knowledge", icon: "knowledge" },
  ] },
  { title: "Account", items: [
    { view: "payments", label: "Payments", icon: "payments" },
    { view: "usage", label: "Usage", icon: "usage" },
    { view: "settings", label: "Settings", icon: "settings" },
  ] },
];
const PHONE: { view: View; label: string; icon: IconName }[] = [
  { view: "map", label: "Map", icon: "map" }, { view: "jobs", label: "Jobs", icon: "jobs" },
  { view: "robots", label: "Robots", icon: "robots" }, { view: "messages", label: "Messages", icon: "messages" },
];
export type Counts = Partial<Record<View, number>>;
/** What is going on inside a screen, listed under it while it is open */
export interface Inside { id: string; label: string; dot: "hot" | "on" | "off" }
const Count = ({ n }: { n?: number }) => (n ? <b className="count" key={n} aria-label={`${n} waiting for you`}>{n}</b> : null);
/** Posting a job belongs to Jobs */
const holds = (view: View, item: View) => view === item || (view === "new" && item === "jobs");
const current = (view: View, item: View) => (holds(view, item) ? "page" as const : undefined);

interface Props { view: View; id: string | null; counts: Counts; inside: Partial<Record<View, Inside[]>>; onGo: () => void }

/** The way around the app. On a phone it opens over the page, from More. */
export function Sidebar({ view, id, counts, inside, onGo }: Props) {
  const nav = useRef<HTMLElement>(null), pill = useRef<HTMLSpanElement>(null);
  const [shut, setShut] = useState<string[]>([]);
  // The marker slides to the screen that is open, also while the list under one unfolds
  useLayoutEffect(() => {
    const place = () => {
      const on = nav.current?.querySelector<HTMLElement>("a[aria-current=page]"), p = pill.current;
      if (!on || !p || !on.offsetHeight) return;
      p.style.transform = `translateY(${on.offsetTop}px)`;
      p.style.height = `${on.offsetHeight}px`;
      p.hidden = !!on.closest("[inert]");
    };
    place();
    const watch = new ResizeObserver(place);
    if (nav.current) watch.observe(nav.current);
    return () => watch.disconnect();
  }, [view, shut]);
  return (
    <div className="sidebar" id="sidebar">
      <a className="give" href={link("new")} onClick={onGo}><i><Icon name="plus" /></i>New job</a>
      <nav aria-label="Main" ref={nav}>
        <span className="nav-pill" ref={pill} hidden aria-hidden="true" />
        {GROUPS.map((g) => (
          <div key={g.title}>
            <h2><button type="button" aria-expanded={!shut.includes(g.title)} onClick={() => setShut((all) => (all.includes(g.title) ? all.filter((t) => t !== g.title) : [...all, g.title]))}>{g.title}<Icon name="down" /></button></h2>
            <div className={`fold${shut.includes(g.title) ? "" : " open"}`} inert={shut.includes(g.title)}><ul>
              {g.items.map((i) => {
                const open = holds(view, i.view), list = inside[i.view] ?? [];
                return (
                  <li key={i.view}>
                    <a href={link(i.view)} aria-current={current(view, i.view)} onClick={onGo}><Icon name={i.icon} />{i.label}<Count n={counts[i.view]} /></a>
                    {list.length ? (
                      <div className={`nav-inside${open ? " open" : ""}`} inert={!open}>
                        <ul>{list.map((x) => <li key={x.id}><a href={link(i.view, x.id)} aria-current={x.id === id ? "true" : undefined} onClick={onGo}><i className={`dot ${x.dot}`} /><span>{x.label}</span></a></li>)}</ul>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul></div>
          </div>
        ))}
      </nav>
      <div className="sidebar-foot">
        <a href="https://robomesh-docs.vercel.app" target="_blank" rel="noreferrer"><Icon name="docs" />Docs</a>
      </div>
    </div>
  );
}

export function PhoneTabs({ view, counts, open, onMore, onGo }: { view: View; counts: Counts; open: boolean; onMore: () => void; onGo: () => void }) {
  return (
    <nav className="tabs" aria-label="Main, short">
      {PHONE.map((i) => (
        <a key={i.view} href={link(i.view)} aria-current={open ? undefined : current(view, i.view)} onClick={onGo}><Icon name={i.icon} />{i.label}<Count n={counts[i.view]} /></a>
      ))}
      <button type="button" aria-expanded={open} aria-controls="sidebar" onClick={onMore}><Icon name={open ? "close" : "more"} />{open ? "Close" : "More"}</button>
    </nav>
  );
}
