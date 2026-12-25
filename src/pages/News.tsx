import { Loud } from "@/brand/Loud";
import { useEffect, useRef, useState } from "react";
import { news, newsDate, newsPicture } from "@/data/news";
import { Reader } from "./Reader";

const LATEST = news[0].date;
const monthOf = (date: string) => newsDate(date).split(" ")[1];
const groupOf = (date: string) => (date === LATEST ? "Recent" : monthOf(date));
const GROUPS = [...new Set(news.map((n) => groupOf(n.date)))];

/**
 * Stories by month. Each month pins under the bar and falls back while the next one slides over it,
 * and the index beside them follows along. A link such as /news/#connectors opens that story.
 */
export function News() {
  const [at, setAt] = useState<number | null>(null);
  const [group, setGroup] = useState(0);
  const months = useRef<HTMLDivElement>(null);

  // The address names the open story, so it can be copied and shared.
  useEffect(() => {
    const open = () => {
      const found = news.findIndex((n) => location.hash === `#${n.id}`);
      if (found >= 0) setAt(found);
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);
  function show(next: number | null) {
    setAt(next);
    history.replaceState(null, "", next === null ? location.pathname : `#${news[next].id}`);
  }

  useEffect(() => {
    const list = months.current!, sections = [...list.children] as HTMLElement[];
    const pins = window.matchMedia("(min-width: 901px) and (prefers-reduced-motion: no-preference)");
    const place = () => {
      const bar = document.querySelector(".dock")!.getBoundingClientRect().bottom + 8;
      let top = list.getBoundingClientRect().top, current = 0;
      sections.forEach((s, i) => {
        const height = s.offsetHeight, next = top + height;
        // A month taller than the window scrolls to its end before it pins.
        s.style.top = `${Math.min(bar, window.innerHeight - height)}px`;
        const gone = pins.matches && i < sections.length - 1
          ? Math.min(Math.max((Math.min(window.innerHeight, bar + height) - next) / (height * 0.8), 0), 1) : 0;
        const inner = s.firstElementChild as HTMLElement;
        inner.style.transform = gone ? `scale(${1 - gone * 0.07})` : "";
        inner.style.opacity = String(1 - gone * 0.9);
        if (top < window.innerHeight * 0.45) current = i;
        top = next;
      });
      if (window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 4) current = sections.length - 1;
      setGroup(current);
    };
    place();
    const sizes = new ResizeObserver(place);
    for (const s of sections) sizes.observe(s);
    window.addEventListener("scroll", place, { passive: true });
    window.addEventListener("resize", place);
    return () => {
      sizes.disconnect();
      window.removeEventListener("scroll", place);
      window.removeEventListener("resize", place);
    };
  }, []);

  function go(to: number) {
    // Pinned sections report where they are stuck, so add up the heights before this one.
    const list = months.current!, bar = document.querySelector(".dock")!.getBoundingClientRect().bottom + 8;
    const before = ([...list.children] as HTMLElement[]).slice(0, to).reduce((sum, s) => sum + s.offsetHeight, 0);
    window.scrollTo({ top: list.getBoundingClientRect().top + window.scrollY + before - bar });
  }

  return (
    <div className="newsroom">
      <div className="index">
        <h1><Loud>{"*News*"}</Loud></h1>
        <nav aria-label="Months">
          {GROUPS.map((g, i) => (
            <button key={g} type="button" aria-current={i === group || undefined} onClick={() => go(i)}>{g}</button>
          ))}
        </nav>
      </div>
      <div ref={months}>
        {GROUPS.map((g) => (
          <section className="month" key={g} aria-label={g}>
            <div>
              <h2>{g}</h2>
              <ul className="news">
                {news.map((n, i) => (groupOf(n.date) === g ? (
                  <li key={n.id}>
                    <button type="button" onClick={() => show(i)}>
                      <time dateTime={n.date}>{newsDate(n.date)}</time>
                      <img src={newsPicture(n.id)} alt="" width="720" height="480" />
                      <strong>{n.title}</strong>
                      <span>{n.lead}</span>
                      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M7 3.5l6.5 6.5L7 16.5" /></svg>
                    </button>
                  </li>
                ) : null))}
              </ul>
            </div>
          </section>
        ))}
      </div>

      {at === null ? null : <Reader at={at} go={show} close={() => show(null)} />}
    </div>
  );
}
