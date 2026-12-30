import { useEffect, useRef, useState, type ReactNode } from "react";
import { Scene, type SceneLink } from "@/brand/Scene";
import type { MeshMap as Map3D } from "@/landing/three/meshmap";
import type { Agent } from "@/types";
import { modelFor } from "./RobotPic";

interface Props {
  /** Colour of the floor */
  floor: string;
  agents: Agent[];
  links: SceneLink[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  dimmed: (agent: Agent) => boolean;
  tag: (agent: Agent) => ReactNode;
}
const LABEL = "Robots on the mesh. Choose one to see what it can do.";

/** The mesh in 3D, with a real button over every robot. Without WebGL, the drawn map takes its place. */
export function MeshMap(props: Props) {
  const { floor, agents, links, selectedId, onSelect, dimmed, tag } = props;
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<Map3D | null>(null);
  const spots = useRef(new Map<string, HTMLElement>());
  const [state, setState] = useState<"loading" | "ready" | "flat">("loading");
  const [, setLoaded] = useState(false);

  useEffect(() => {
    let gone = false;
    import("@/landing/three/meshmap")
      .then(({ createMeshMap }) => {
        if (gone || !host.current) return;
        let placed = false;
        map.current = createMeshMap(host.current, (id, x, y, height) => {
          if (!placed) { placed = true; setState("ready"); }
          const el = spots.current.get(id);
          if (!el) return;
          el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, 0)`;
          el.style.setProperty("--tall", `${height.toFixed(0)}px`);
        });
        setLoaded(true);
      })
      .catch(() => { if (!gone) setState("flat"); });
    return () => { gone = true; map.current?.dispose(); map.current = null; };
  }, []);

  useEffect(() => { map.current?.tone(floor); });
  useEffect(() => {
    map.current?.update(
      agents.map((a) => ({ id: a.id, x: a.x, y: a.y, model: modelFor(a), busy: a.status === "working", dim: dimmed(a), off: a.status === "offline" })),
      links, selectedId,
    );
  });

  if (state === "flat") return <Scene {...props} label={LABEL} />;
  return (
    <div className="map3d" ref={host} role="group" aria-label={LABEL}>
      {state === "loading" ? <p className="map-wait" role="status">Bringing in the robots</p> : null}
      {agents.map((a) => (
        <button key={a.id} type="button" ref={(el) => { if (el) spots.current.set(a.id, el); else spots.current.delete(a.id); }}
          className={`spot${a.id === selectedId ? " on" : ""}${dimmed(a) ? " dim" : ""}`} hidden={state !== "ready"}
          aria-pressed={a.id === selectedId} onClick={() => onSelect(a.id)}>
          <span className="spot-name">{a.name}</span>
          {tag(a)}
        </button>
      ))}
    </div>
  );
}
