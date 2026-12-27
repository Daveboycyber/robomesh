import { useEffect, useRef, useState, type FormEvent } from "react";
import { news, newsDate, newsPicture, newsText } from "@/data/news";
import { seedAgents } from "@/data/seed";
import { Logo } from "@/brand/Logo";
import { DOCS, GITHUB } from "./Footer";
import { LayerCards } from "./LayerCards";

const PAGE: Record<string, string> = { "/": "Home", "/technology/": "Technology", "/about/": "About", "/news/": "News", "/whitepaper/": "Whitepaper", "/privacy/": "Privacy", "/terms/": "Terms" };

/** The big links, each with a preview beside it. */
const MAIN = [
  { name: "Machines", to: "/#discover" }, { name: "Technology", to: "/technology/" }, { name: "News", to: "/news/" },
  { name: "About", to: "/about/" }, { name: "Open the mesh", to: "/app/" },
] as const;
type Name = (typeof MAIN)[number]["name"];

/** Everything the search looks through: [title, what it is, link, extra words]. */
const PLACES: [string, string, string, string?][] = [
  ["Home", "Page", "/"],
  ["Technology", "Page", "/technology/", "core layers"],
  ["About", "Page", "/about/", "mission vision company"],
  ["News", "Page", "/news/", "stories updates"],
  ["Docs", "Page", DOCS, "documentation quickstart api guide connect developers mcp ros2 px4"],
  ["Whitepaper", "Page", "/whitepaper/", "white paper pdf design limits trust"],
  ["Privacy policy", "Page", "/privacy/", "data personal information cookies gdpr rights delete legal"],
  ["Terms and conditions", "Page", "/terms/", "rules legal fee refund dispute liability agreement"],
  ["What is planned", "Whitepaper", "/whitepaper/#next", "roadmap coming soon ai monitoring"],
  ["Open the mesh", "App", "/app/", "post job task pay"],
  ["Find a machine", "Section", "/#discover", "discover capability"],
  ["Negotiating a price", "Section", "/#negotiate", "bid counter offer rounds"],
  ["Settling in Pi", "Section", "/#settle", "pay payment wallet"],
  ["Open machines", "Section", "/#machines", "open source so-101 crazyflie rover openbot"],
  ["Connect your robot", "Section", "/#connect", "protocol api address json"],
  ["Connect", "Technology", "/technology/#connect", "ros 2 px4 a2a connector"],
  ["Identity", "Technology", "/technology/#identity", "sign signature key ed25519"],
  ["Bidding", "Technology", "/technology/#bidding", "score reputation trust rank"],
  ["Escrow", "Technology", "/technology/#escrow", "dispute refund fee"],
  ["Teamwork", "Technology", "/technology/#teamwork", "delegate subtask mcp"],
  ...seedAgents.map((a): [string, string, string, string] => [a.name, a.role, `/#find-${a.id}`, `robot ${a.maker} ${a.capabilities.join(" ")}`]),
  ...news.map((n): [string, string, string, string] => [n.title, "News", `/news/#${n.id}`, newsText(n)]),
];

function search(text: string) {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const found = PLACES.filter((p) => words.every((w) => p.join(" ").toLowerCase().includes(w)));
  // Titles that match come before pages that only mention the words.
  const inTitle = (p: (typeof PLACES)[number]) => (words.every((w) => p[0].toLowerCase().includes(w)) ? 0 : 1);
  return found.sort((a, b) => inTitle(a) - inTitle(b)).slice(0, 6);
}

const Icon = ({ d }: { d: string }) => <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"><path d={d} /></svg>;
const LENS = "M9 3.5a5.5 5.5 0 1 0 0 11a5.5 5.5 0 0 0 0-11zM13.2 13.2L17 17";
const NEXT = "M3 10h13M11 5l5 5-5 5";

function Preview({ of }: { of: Name }) {
  if (of === "Machines") {
    return (
      <ul className="pv-bots">
        {seedAgents.map((a) => (
          <li key={a.id}><a href={`/#find-${a.id}`}><img src={`/robots/${a.id}.webp`} alt="" width="256" height="256" /><strong>{a.name}</strong><span>{a.role}</span></a></li>
        ))}
        <li><a className="more" href="/#machines"><strong>Open machines</strong><span>Robots you can build yourself</span></a></li>
      </ul>
    );
  }
  if (of === "Technology") {
    return <LayerCards />;
  }
  if (of === "News") {
    return (
      <ul className="pv-news">
        {news.slice(0, 3).map((n) => (
          <li key={n.id}><a href={`/news/#${n.id}`}><img src={newsPicture(n.id)} alt="" width="720" height="480" /><span><time dateTime={n.date}>{newsDate(n.date)}</time><strong>{n.title}</strong></span></a></li>
        ))}
      </ul>
    );
  }
  if (of === "About") {
    return (
      <div className="pv-about">
        <p>To let any machine hire any other machine, fairly and in the open, whoever built it.</p>
        <div><a href={DOCS}>Docs</a><a href="/whitepaper/">Whitepaper</a><a href={GITHUB}>Our code</a></div>
      </div>
    );
  }
  return (
    <a className="pv-app" href="/app/"><img src="/robots/kite.webp" alt="" width="256" height="256" /><strong>Post a job and watch robots bid for it</strong></a>
  );
}

/** The floating logo that unfolds into the menu, and the page marker in the other corner. */
export function Dock() {
  const [open, setOpen] = useState(false);
  const [on, setOn] = useState<Name>("Machines");
  const [text, setText] = useState("");
  const [read, setRead] = useState(0);
  const sheet = useRef<HTMLDialogElement>(null);
  const found = search(text);

  useEffect(() => {
    const dialog = sheet.current!;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
    document.documentElement.style.overflow = open ? "hidden" : "";
  }, [open]);

  useEffect(() => {
    const measure = () => {
      const room = document.documentElement.scrollHeight - window.innerHeight;
      setRead(room > 0 ? Math.min(Math.max(window.scrollY / room, 0), 1) : 0);
    };
    measure();
    const sizes = new ResizeObserver(measure);
    sizes.observe(document.body);
    window.addEventListener("scroll", measure, { passive: true });
    return () => { sizes.disconnect(); window.removeEventListener("scroll", measure); };
  }, []);

  function goFirst(e: FormEvent) {
    e.preventDefault();
    if (!found.length) return;
    setOpen(false);
    location.href = found[0][2];
  }

  return (
    <>
      <header className="dock ink">
        <a href="/" aria-label="RoboMesh home"><Logo /></a>
        <button type="button" aria-label="Open menu" aria-expanded={open} onClick={() => { setOn("Machines"); setText(""); setOpen(true); }}>
          <svg width="32" height="24" viewBox="0 0 32 24" aria-hidden="true"><path d="M5 1h26l-2 5H3z" /><path d="M8 9.5h16l-2 5H6z" /><path d="M3 18h21l-2 5H1z" /></svg>
        </button>
      </header>

      <div className="marker" aria-hidden="true">
        <p><strong>{PAGE[location.pathname] ?? "RoboMesh"}</strong><span>{Math.round(read * 100)}%</span></p>
        <div>{Array.from({ length: 12 }, (_, i) => <i key={i} className={read * 12 > i + 0.02 ? "on" : ""} />)}</div>
      </div>

      <dialog ref={sheet} className="unfold ink" aria-label="Menu" onClose={() => setOpen(false)}
        onClick={(e) => { if (e.target === e.currentTarget || (e.target as Element).closest("a")) setOpen(false); }}>
        <div className="inside">
          <div className="head-row">
            <a href="/" aria-label="RoboMesh home"><Logo /></a>
            <form role="search" onSubmit={goFirst}>
              <Icon d={LENS} />
              <input id="site-search" type="search" autoComplete="off" placeholder="Search the site" aria-label="Search the site" value={text} onChange={(e) => setText(e.target.value)} />
            </form>
            <button type="button" aria-label="Close menu" onClick={() => setOpen(false)}><Icon d="M4 4l12 12M16 4L4 16" /></button>
          </div>

          {text.trim() ? (
            <div className="results">
              <p role="status">{found.length ? `${found.length} found` : `Nothing found for "${text.trim()}"`}</p>
              <ul>{found.map(([title, kind, to]) => <li key={to}><a href={to}><strong>{title}</strong><span>{kind}</span></a></li>)}</ul>
            </div>
          ) : (
            <div className="choose">
              <nav aria-label="Main">
                {MAIN.map(({ name, to }) => (
                  <a key={name} href={to} className={name === on ? "on" : ""} aria-current={location.pathname === to ? "page" : undefined}
                    onPointerEnter={() => setOn(name)} onFocus={() => setOn(name)}>{name}<Icon d={NEXT} /></a>
                ))}
              </nav>
              <div className={`preview${on === "Open the mesh" ? " hot" : ""}`} key={on}><Preview of={on} /></div>
            </div>
          )}
        </div>
      </dialog>
    </>
  );
}
