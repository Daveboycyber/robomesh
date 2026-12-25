import type { ReactNode } from "react";
import { Loud } from "@/brand/Loud";
import { GITHUB } from "./Footer";
import { Sections, type Section } from "./Sections";
import "./whitepaper.css";
import "./legal.css";

/** Where people reach us about either page. */
export const ISSUES = `${GITHUB}/issues`;

interface Props { title: string; lead: ReactNode; from: string; brief: string[][]; sections: Section[] }

/** The privacy policy or the terms: the short version first, then every section. */
export function Legal({ title, lead, from, brief, sections }: Props) {
  return (
    <div className="wp legal">
      <header>
        <h1><Loud>{title}</Loud></h1>
        <p className="lead">{lead}</p>
        <p className="updated">In effect from {from}</p>
        <ul className="brief">{brief.map(([what, how]) => <li key={what}><strong>{what}</strong><p>{how}</p></li>)}</ul>
      </header>
      <Sections of={sections} />
    </div>
  );
}
