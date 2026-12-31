import { useState } from "react";
import { Grip } from "./Grip";

const KEY = "robomesh:beta-bar-closed";

// Storage can be blocked inside embedded browsers; the bar then just returns next visit.
function wasClosed() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function BetaBar() {
  const [closed, setClosed] = useState(wasClosed);
  if (closed) return null;

  function close() {
    setClosed(true);
    try {
      localStorage.setItem(KEY, "1");
    } catch {
      /* nothing to remember */
    }
  }

  return (
    <aside className="beta" aria-label="Announcement">
      <a href="/news/#clear-settling">
        <Grip size={18} />
        RoboMesh is in beta
        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" className="beta-arrow">
          <path d="M2.5 8h11M9.5 4l4 4-4 4" />
        </svg>
      </a>
      <button type="button" onClick={close} aria-label="Close beta announcement">
        <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
          <path d="M2 2l8 8M10 2l-8 8" />
        </svg>
      </button>
    </aside>
  );
}
