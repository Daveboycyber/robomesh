import type { ReactNode } from "react";
import { link, type View } from "@/lib/route";
import { Icon, type IconName } from "./Icon";

export const GROUPS: { title: string; items: { view: View; label: string; icon: IconName }[] }[] = [
  { title: "Operate", items: [
    { view: "jobs", label: "Jobs", icon: "jobs" },
    { view: "robots", label: "Robots and agents", icon: "robots" },
    { view: "map", label: "Live map", icon: "map" },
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
  { view: "jobs", label: "Jobs", icon: "jobs" }, { view: "robots", label: "Robots", icon: "robots" },
  { view: "messages", label: "Messages", icon: "messages" }, { view: "map", label: "Map", icon: "map" },
];
export type Counts = Partial<Record<View, number>>;
const Count = ({ n }: { n?: number }) => (n ? <b className="count" aria-label={`${n} waiting for you`}>{n}</b> : null);
/** Posting a job belongs to Jobs */
const current = (view: View, item: View) => (view === item || (view === "new" && item === "jobs") ? "page" as const : undefined);

interface Props { view: View; counts: Counts; onGo: () => void; children: ReactNode }

/** The way around the app. On a phone it opens over the page, from More. */
export function Sidebar({ view, counts, onGo, children }: Props) {
  return (
    <div className="sidebar" id="sidebar">
      {children}
      <nav aria-label="Main">
        {GROUPS.map((g) => (
          <div key={g.title}>
            <h2>{g.title}</h2>
            <ul>
              {g.items.map((i) => (
                <li key={i.view}>
                  <a href={link(i.view)} aria-current={current(view, i.view)} onClick={onGo}><Icon name={i.icon} />{i.label}<Count n={counts[i.view]} /></a>
                </li>
              ))}
            </ul>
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
