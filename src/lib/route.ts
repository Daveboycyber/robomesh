import { useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";

export const VIEWS = ["map", "jobs", "new", "robots", "messages", "activity", "knowledge", "payments", "usage", "settings"] as const;
export type View = (typeof VIEWS)[number];
export interface Route { view: View; id: string | null }

const BASE = "/app/";
/** The address of a screen: /app/jobs, /app/robots/kite */
export const link = (view: View, id?: string) => `${BASE}${view}${id ? `/${encodeURIComponent(id)}` : ""}`;

export function readRoute(path: string): Route {
  const [view, id] = path.replace(/^\/app\/?/, "").split("/");
  if (!VIEWS.includes(view as View)) return { view: "map", id: null };
  try { return { view: view as View, id: id ? decodeURIComponent(id) : null }; } catch { return { view: view as View, id: null }; }
}

const MOVED = "robomesh:moved";
/** Opens a screen without loading the page again. */
export function goTo(address: string) {
  if (address !== location.pathname) history.pushState(null, "", address);
  window.dispatchEvent(new Event(MOVED));
}

/** Which screen is open, kept in the address so that Back works and a screen can be shared. */
export function useRoute(): [Route, (view: View, id?: string) => void] {
  const [route, setRoute] = useState(() => readRoute(location.pathname));
  useEffect(() => {
    let at = location.pathname;
    const show = (back: boolean) => {
      if (location.pathname === at) return;
      at = location.pathname;
      const next = readRoute(at);
      // Going back, draw it at once, so that the browser can return to where you were on the page
      if (back) return flushSync(() => setRoute(next));
      const draw = () => { setRoute(next); window.scrollTo({ top: 0, behavior: "instant" }); };
      if (!document.startViewTransition || matchMedia("(prefers-reduced-motion: reduce)").matches) return draw();
      // The old screen fades as the new one rises. The colours of the page change another way: see theme.ts
      const root = document.documentElement;
      root.classList.add("going");
      const change = document.startViewTransition(() => flushSync(draw));
      change.ready.catch(() => {}); // another one started first
      void change.finished.finally(() => root.classList.remove("going"));
    };
    const moved = () => show(false), back = () => show(true);
    // Ordinary links work as links everywhere else: a new tab, copying the address, middle click
    const click = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element).closest?.("a");
      if (!a || a.target || a.hasAttribute("download") || a.origin !== location.origin || !a.pathname.startsWith(BASE) || a.hash) return;
      e.preventDefault();
      goTo(a.pathname);
    };
    window.addEventListener(MOVED, moved);
    window.addEventListener("popstate", back);
    document.addEventListener("click", click);
    return () => { window.removeEventListener(MOVED, moved); window.removeEventListener("popstate", back); document.removeEventListener("click", click); };
  }, []);
  return [route, useCallback((view, id) => goTo(link(view, id)), [])];
}
