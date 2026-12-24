import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { news, newsDate, newsPicture } from "@/data/news";

const SIZES = [18, 21, 24];
const Icon = ({ d }: { d: string }) => <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>;

/** One story over the blurred page. The title shrinks and stays while the text scrolls under it. */
export function Reader({ at, go, close }: { at: number; go(to: number): void; close(): void }) {
  const item = news[at];
  const box = useRef<HTMLDialogElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const [small, setSmall] = useState(false);
  const [size, setSize] = useState(0);
  const [shared, setShared] = useState("");
  const older = at < news.length - 1, newer = at > 0;

  useEffect(() => {
    const dialog = box.current!;
    if (!dialog.open) dialog.showModal();
    document.documentElement.style.overflow = "hidden";
    return () => { document.documentElement.style.overflow = ""; };
  }, []);

  // Start each story at the top, and keep room for the full title so nothing jumps when it shrinks.
  useLayoutEffect(() => {
    box.current!.scrollTop = 0;
    setSmall(false);
    setShared("");
    const fit = () => {
      const el = head.current!;
      if (el.querySelector(".small")) return;
      el.style.height = "";
      el.style.height = `${el.offsetHeight}px`;
    };
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [at]);

  useEffect(() => {
    if (!shared) return;
    const timer = window.setTimeout(() => setShared(""), 2500);
    return () => window.clearTimeout(timer);
  }, [shared]);

  async function share() {
    const url = `${location.origin}/news/#${item.id}`;
    try {
      if (navigator.share) await navigator.share({ title: item.title, url });
      else { await navigator.clipboard.writeText(url); setShared("Link copied"); }
    } catch (error) {
      if ((error as Error).name !== "AbortError") setShared("Could not share");
    }
  }

  return (
    <dialog ref={box} className="reader" aria-labelledby="reader-title" onClose={close}
      onScroll={(e) => setSmall(e.currentTarget.scrollTop > 40)}
      onClick={(e) => { if (!(e.target as Element).closest(".sheet, button")) box.current!.close(); }}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft" && newer) go(at - 1);
        if (e.key === "ArrowRight" && older) go(at + 1);
      }}>
      <div className="desk">
        <div className="tools">
          <button type="button" aria-label="Close" onClick={() => box.current!.close()}><Icon d="M4 4l12 12M16 4L4 16" /></button>
        </div>
        <article key={item.id}>
          <div className="headline" ref={head}>
            <div className={`sheet${small ? " small" : ""}`}>
              <time dateTime={item.date}>{newsDate(item.date)}</time>
              <h2 id="reader-title">{item.title}</h2>
            </div>
          </div>
          <div className="sheet text" style={{ fontSize: SIZES[size] }}>
            <img src={newsPicture(item.id)} alt="" width="720" height="480" />
            <p className="opening">{item.lead}</p>
            {item.body.map((b, i) => (
              typeof b === "string" ? <p key={i}>{b}</p>
                : "h" in b ? <h3 key={i}>{b.h}</h3>
                : "list" in b ? <ul key={i}>{b.list.map((line) => <li key={line}>{line}</li>)}</ul>
                : <p key={i}><a className="text-link" href={b.link[1]}>{b.link[0]}</a></p>
            ))}
          </div>
        </article>
        <div className="tools" role="group" aria-label="Story tools">
          <button type="button" aria-label="Share" onClick={() => void share()}><Icon d="M10 12.5V3M6.5 6L10 2.5 13.5 6M4 10v7h12v-7" /></button>
          <button type="button" aria-label="Newer story" disabled={!newer} onClick={() => go(at - 1)}><Icon d="M12.5 4l-6 6 6 6" /></button>
          <button type="button" aria-label="Older story" disabled={!older} onClick={() => go(at + 1)}><Icon d="M7.5 4l6 6-6 6" /></button>
          <button type="button" aria-label="Larger text" disabled={size === SIZES.length - 1} onClick={() => setSize(size + 1)}>A+</button>
          <button type="button" aria-label="Smaller text" disabled={size === 0} onClick={() => setSize(size - 1)}>A-</button>
          <span role="status">{shared}</span>
        </div>
      </div>
    </dialog>
  );
}
