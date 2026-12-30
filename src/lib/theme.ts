import { useEffect, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import type { Theme } from "./settings";

const PAGE = { light: "#f3eee1", dark: "#151310" };
/** The floor of the 3D map. The robots are charcoal, so in the dark it is a middle tone they still stand out on. */
export const FLOOR = { light: "#f3eee1", dark: "#a89f8c" };

/** Colours the page as the operator chose, and says which it is now. `app/index.html` does the same before the first paint. */
export function useTheme(theme: Theme): "light" | "dark" {
  const [night, setNight] = useState(() => matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    const device = matchMedia("(prefers-color-scheme: dark)");
    const change = () => setNight(device.matches);
    device.addEventListener("change", change);
    return () => device.removeEventListener("change", change);
  }, []);
  const now = theme === "device" ? (night ? "dark" : "light") : theme;
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = now;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", PAGE[now]);
  }, [now]);
  return now;
}

const FADE = 320;
let fading: ReturnType<typeof setTimeout> | undefined;

/** Changes the colours smoothly: the new ones spread in a circle from what was pressed, or fade in where a browser cannot do that. */
export function changeColours(apply: () => void) {
  const root = document.documentElement;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return apply();
  if (!document.startViewTransition) {
    root.classList.add("fading");
    apply();
    clearTimeout(fading);
    fading = setTimeout(() => root.classList.remove("fading"), FADE);
    return;
  }
  const from = document.activeElement?.getBoundingClientRect();
  const known = from && document.activeElement !== document.body;
  const x = known ? from.x + from.width / 2 : innerWidth, y = known ? from.y + from.height / 2 : 0;
  const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  // Rejected when another change starts before this one is done, and then there is nothing to animate
  document.startViewTransition(() => flushSync(apply)).ready.then(() => {
    root.animate({ clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${far}px at ${x}px ${y}px)`] },
      { duration: 550, easing: "cubic-bezier(0.4, 0, 0.2, 1)", pseudoElement: "::view-transition-new(root)" });
  }).catch(() => {});
}
