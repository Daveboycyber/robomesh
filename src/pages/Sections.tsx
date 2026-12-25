import { useEffect, useState, type ReactNode } from "react";

export interface Section { id: string; title: string; body: ReactNode }

/** Numbered sections of a long page, beside a list of contents that marks the one being read. */
export function Sections({ of }: { of: Section[] }) {
  const [near, setNear] = useState(0);
  useEffect(() => {
    const read = () => {
      let at = 0;
      of.forEach((s, i) => { if (document.getElementById(s.id)!.getBoundingClientRect().top < window.innerHeight * 0.35) at = i; });
      setNear(at);
    };
    read();
    window.addEventListener("scroll", read, { passive: true });
    return () => window.removeEventListener("scroll", read);
  }, [of]);

  return (
    <>
      <nav aria-label="Contents">
        <strong>Contents</strong>
        {of.map((s, i) => <a key={s.id} href={`#${s.id}`} aria-current={i === near ? "true" : undefined}><i>{i + 1}</i>{s.title}</a>)}
      </nav>
      <div className="wp-text">
        {of.map((s, i) => <section key={s.id} id={s.id}><h2><i>{i + 1}</i>{s.title}</h2>{s.body}</section>)}
      </div>
    </>
  );
}
