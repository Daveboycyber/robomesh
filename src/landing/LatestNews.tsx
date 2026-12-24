import { useEffect, useState } from "react";
import { news, newsDate } from "@/data/news";

const SHOWN = news.slice(0, 5);

const Arrow = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M7 3.5l6.5 6.5L7 16.5" /></svg>
);

/** A small stack of the newest stories in the hero. It turns by itself until someone points at it. */
export function LatestNews({ on }: { on: boolean }) {
  const [at, setAt] = useState(0);
  const [held, setHeld] = useState(false);
  const item = SHOWN[at];

  useEffect(() => {
    if (!on || held || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(() => setAt((i) => (i + 1) % SHOWN.length), 5000);
    return () => window.clearTimeout(timer);
  }, [at, on, held]);

  return (
    <aside className={`latest${on ? " on" : ""}`} aria-label="Recent news" inert={!on}
      onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <div className="stack">
        <article key={item.id}>
          <time dateTime={item.date}>{newsDate(item.date)}</time>
          <a href={`/news/#${item.id}`}><strong>{item.title}</strong><Arrow /></a>
        </article>
        <div className="dots">
          {SHOWN.map((n, i) => (
            <button key={n.id} type="button" aria-label={`Story ${i + 1}: ${n.title}`} aria-current={i === at || undefined} onClick={() => setAt(i)} />
          ))}
        </div>
      </div>
      <a className="btn primary more" href="/news/">Recent news<Arrow /></a>
    </aside>
  );
}
