import type { ReactNode } from "react";
import type { Agent } from "@/types";
import { Machine } from "./Machines";

export type SceneLink = { from: string; to: string; kind: "ask" | "bid" | "won" };

interface SceneProps {
  agents: Agent[];
  links: SceneLink[];
  label: string;
  selectedId?: string | null;
  dimmed?: (agent: Agent) => boolean;
  onSelect?: (id: string) => void;
  tag?: (agent: Agent) => ReactNode;
}

/** The mesh floor: every agent drawn where it stands, with the links between them. */
export function Scene({ agents, links, label, selectedId, dimmed, onSelect, tag }: SceneProps) {
  const at = new Map(agents.map((a) => [a.id, a]));
  const ordered = [...agents].sort((a, b) => a.y - b.y);

  return (
    <div className="scene" role="group" aria-label={label}>
      <svg className="scene-art" width="100%" height="100%" aria-hidden="true">
        <defs>
          <pattern id="floor" width="72" height="41.6" patternUnits="userSpaceOnUse">
            <path d="M0 20.8L36 0L72 20.8L36 41.6Z" className="floor-line" />
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#floor)" />
        {links.map((l) => {
          const a = at.get(l.from), b = at.get(l.to);
          if (!a || !b || a === b) return null;
          return (
            <line
              key={`${l.from}-${l.to}-${l.kind}`}
              className={`link ${l.kind}`}
              x1={`${a.x}%`} y1={`${a.y}%`} x2={`${b.x}%`} y2={`${b.y}%`}
            />
          );
        })}
        {ordered.map((a) => (
          <svg key={a.id} x={`${a.x}%`} y={`${a.y}%`} overflow="visible">
            <g className={`body${a.id === selectedId ? " on" : ""}${dimmed?.(a) ? " dim" : ""}`}>
              <ellipse className="ring" rx="58" ry="33.5" />
              <Machine agent={a} />
            </g>
          </svg>
        ))}
      </svg>
      {ordered.map((a) => {
        const inner = (
          <>
            <span className="node-name">{a.name}</span>
            {tag?.(a)}
          </>
        );
        const cls = `node${a.id === selectedId ? " on" : ""}${dimmed?.(a) ? " dim" : ""}`;
        const style = { left: `${a.x}%`, top: `${a.y}%` };
        return onSelect ? (
          <button key={a.id} type="button" className={cls} style={style}
            aria-pressed={a.id === selectedId} onClick={() => onSelect(a.id)}>
            {inner}
          </button>
        ) : (
          <div key={a.id} className={cls} style={style}>{inner}</div>
        );
      })}
    </div>
  );
}
