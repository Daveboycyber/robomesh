import { useEffect, useLayoutEffect, useRef, useState } from "react";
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
const DOCS = "https://robomesh-docs.vercel.app";
/** For people who build robots and agents. All of these are pages in the docs. */
export const TOOLS: { href: string; label: string; icon: IconName }[] = [
  { href: `${DOCS}/introduction/quickstart`, label: "Quickstart", icon: "start" },
  { href: `${DOCS}/connect`, label: "Connect a robot", icon: "plug" },
  { href: `${DOCS}/reference/api`, label: "HTTP API", icon: "code" },
  { href: `${DOCS}/reference/protocol`, label: "Robot protocol", icon: "protocol" },
  { href: `${DOCS}/reference/mcp`, label: "MCP server", icon: "mcp" },
  { href: `${DOCS}/self-hosting`, label: "Run it yourself", icon: "server" },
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

interface Props { view: View; id: string | null; counts: Counts; inside: Partial<Record<View, Inside[]>>;
  /** Only the icons, to leave more room for the page */
  small?: boolean; onGo: () => void }

/** The way around the app. On a phone it opens over the page, from More. */
export function Sidebar({ view, id, counts, inside, small, onGo }: Props) {
  const nav = useRef<HTMLElement>(null), pill = useRef<HTMLSpanElement>(null);
  const [shut, setShut] = useState<string[]>([]);
  const heading = (title: string) => (
    <h2 inert={small}><button type="button" aria-expanded={!shut.includes(title)} onClick={() => setShut((all) => (all.includes(title) ? all.filter((t) => t !== title) : [...all, title]))}><span className="word">{title}</span><Icon name="down" /></button></h2>
  );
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
  }, [view, shut, small]);
  // With only icons there are no headings to unfold a group with, so all of them show
  const folded = (title: string) => !small && shut.includes(title);
  return (
    <div className={`sidebar${small ? " small" : ""}`} id="sidebar">
      <a className="give" href={link("new")} onClick={onGo} title={small ? "New job" : undefined}><i><Icon name="plus" /></i><span className="word">New job</span></a>
      <nav aria-label="Main" ref={nav}>
        <span className="nav-pill" ref={pill} hidden aria-hidden="true" />
        {GROUPS.map((g) => (
          <div key={g.title}>
            {heading(g.title)}
            <div className={`fold${folded(g.title) ? "" : " open"}`} inert={folded(g.title)}><ul>
              {g.items.map((i) => {
                const open = holds(view, i.view) && !small, list = inside[i.view] ?? [];
                return (
                  <li key={i.view}>
                    <a href={link(i.view)} aria-current={current(view, i.view)} onClick={onGo} title={small ? i.label : undefined}><Icon name={i.icon} /><span className="word">{i.label}</span><Count n={counts[i.view]} /></a>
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
        <div>
          {heading("Dev tools")}
          <div className={`fold${folded("Dev tools") ? "" : " open"}`} inert={folded("Dev tools")}><ul>
            {TOOLS.map((t) => (
              <li key={t.href}><a className="outside" href={t.href} target="_blank" rel="noreferrer" title={small ? t.label : undefined}><Icon name={t.icon} /><span className="word">{t.label}</span><Icon name="out" /></a></li>
            ))}
          </ul></div>
        </div>
      </nav>
      <div className="sidebar-foot">
        <a href={DOCS} target="_blank" rel="noreferrer" title={small ? "Docs" : undefined}><Icon name="docs" /><span className="word">Docs</span></a>
      </div>
    </div>
  );
}

/** Too little room for a side bar: it opens from More instead. The same width as in app.css. */
const PHONE_WIDE = "(max-width: 860px)";
export function usePhone() {
  const [phone, setPhone] = useState(() => matchMedia(PHONE_WIDE).matches);
  useEffect(() => {
    const media = matchMedia(PHONE_WIDE), change = () => setPhone(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  return phone;
}

/** On the edge of the side bar: makes it narrow, or wide again. Ctrl B does the same. */
export function SideToggle({ small, onToggle }: { small: boolean; onToggle: () => void }) {
  const toggle = useRef(onToggle);
  toggle.current = onToggle;
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "b" || !(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.repeat || matchMedia(PHONE_WIDE).matches) return;
      e.preventDefault();
      toggle.current();
    };
    document.addEventListener("keydown", key);
    return () => document.removeEventListener("keydown", key);
  }, []);
  const label = small ? "Open the side bar" : "Close the side bar";
  return (
    <button type="button" className="side-toggle tipped" aria-label={label} aria-expanded={!small} aria-controls="sidebar" aria-keyshortcuts="Control+B" onClick={onToggle}>
      <Icon name="back" /><span className="tip" aria-hidden="true">{label} <kbd>Ctrl B</kbd></span>
    </button>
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
