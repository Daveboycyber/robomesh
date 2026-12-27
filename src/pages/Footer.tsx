import { useEffect, useState } from "react";
import { seedAgents } from "@/data/seed";
import { Logo } from "@/brand/Logo";

export const GITHUB = "https://github.com/Daveboycyber/RoboMesh";
export const DOCS = "https://robomesh-docs.vercel.app";

const Arrow = () => <svg width="16" height="16" viewBox="0 0 20 20" aria-hidden="true"><path d="M7 3.5l6.5 6.5L7 16.5" /></svg>;

export const GitHubMark = () => (
  <svg className="gh" width="24" height="24" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82A7.6 7.6 0 018 3.87c.68 0 1.36.09 2 .26 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0016 8c0-4.42-3.58-8-8-8z" /></svg>
);

/** The end of every public page, drawn as a mesh: joined cells with a node at every crossing. */
export function Footer() {
  return (
    <footer className="foot">
      <div className="board">
        {seedAgents.map((a, i) => (
          <a key={a.id} className={`slot bot${i === seedAgents.length - 1 ? " end" : ""}`} href={`/#find-${a.id}`} aria-label={`${a.name}, ${a.role}`}>
            <img src={`/robots/${a.id}.webp`} alt="" width="256" height="256" />
            <strong>{a.name}</strong>
          </a>
        ))}

        <a className="slot w4 go" href="/#connect"><strong>Open protocol</strong><span>Three messages and your robot is in</span><Arrow /></a>
        <a className="slot w3 go" href="/technology/"><strong>Core technology</strong><span>Five layers under every job</span><Arrow /></a>
        <a className="slot w3 go end" href="/#machines"><strong>Open machines</strong><span>Robots you can build yourself</span><Arrow /></a>

        <nav className="slot w4 pages" aria-label="Footer"><a href="/about/">About</a><a href="/news/">News</a><a href={DOCS}>Docs</a><a href="/whitepaper/">Whitepaper</a><a href="/privacy/">Privacy</a><a href="/terms/">Terms</a></nav>
        <a className="slot w3 act" href={GITHUB}>Our code<Arrow /></a>
        <a className="slot w3 act main end" href="/app/">Open the mesh<Arrow /></a>

        <a className="slot w4 sign" href="/" aria-label="RoboMesh home"><Logo /></a>
        <p className="slot w5">Work for every machine, whoever built it. The robots and jobs shown on this site are examples.</p>
        <a className="slot w1 social end" href={GITHUB} aria-label="RoboMesh on GitHub"><GitHubMark /></a>
      </div>
    </footer>
  );
}

/** A round button that appears once the page has been scrolled. */
export function BackToTop() {
  const [far, setFar] = useState(false);
  useEffect(() => {
    const read = () => setFar(window.scrollY > 300);
    read();
    window.addEventListener("scroll", read, { passive: true });
    return () => window.removeEventListener("scroll", read);
  }, []);
  return (
    <button type="button" className={`up${far ? " on" : ""}`} aria-label="Back to top" inert={!far} onClick={() => window.scrollTo({ top: 0 })}>
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d="M3.5 13L10 6.5l6.5 6.5" /></svg>
    </button>
  );
}
