import type { Agent, Task } from "@/types";

interface MeshViewProps {
  agents: Agent[];
  tasks?: Task[];
  selectedId: string | null;
  onSelect: (id: string) => void;
}

function clampCoord(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function MeshView({ agents, tasks = [], selectedId, onSelect }: MeshViewProps) {
  const selected = agents.find((a) => a.id === selectedId) ?? agents[0];

  const posMap = new Map<string, { x: number; y: number }>();
  for (const a of agents) {
    posMap.set(a.id, {
      x: clampCoord(a.x, 14, 86),
      y: clampCoord(a.y, 18, 82),
    });
  }

  // Highlight active coordination links from requester -> bidders / awarded worker.
  const activeEdges: Array<{ key: string; x1: number; y1: number; x2: number; y2: number; mode: "working" | "bidding" }> = [];
  const seenEdge = new Set<string>();
  for (const t of tasks) {
    const reqAgent =
      agents.find((a) => a.id === t.requesterId || a.name === t.requester) ?? null;
    if (!reqAgent) continue;
    const p1 = posMap.get(reqAgent.id);
    if (!p1) continue;

    if ((t.status === "working" || t.status === "awarded") && t.awardedTo) {
      const p2 = posMap.get(t.awardedTo);
      if (p2 && t.awardedTo !== reqAgent.id) {
        const key = `work-${reqAgent.id}-${t.awardedTo}`;
        if (!seenEdge.has(key)) {
          seenEdge.add(key);
          activeEdges.push({ key, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, mode: "working" });
        }
      }
    } else if (t.status === "open" || t.status === "negotiating") {
      for (const b of t.bids) {
        if (!b.active || b.agentId === reqAgent.id) continue;
        const p2 = posMap.get(b.agentId);
        if (!p2) continue;
        const key = `bid-${reqAgent.id}-${b.agentId}`;
        if (!seenEdge.has(key)) {
          seenEdge.add(key);
          activeEdges.push({ key, x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y, mode: "bidding" });
        }
      }
    }
  }

  const selPos = selected ? posMap.get(selected.id) : null;

  return (
    <div>
      <div className="mesh" role="group" aria-label="Agent mesh">
        <div className="mesh-hud">
          <span>MESH TOPOLOGY · {agents.length} NODES</span>
          <span>
            {activeEdges.length > 0
              ? `${activeEdges.length} ACTIVE LINK${activeEdges.length === 1 ? "" : "S"}`
              : "STANDBY"}
          </span>
        </div>

        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
          aria-hidden
        >
          {/* Base peer mesh lines */}
          {agents.map((a, i) => {
            const b = agents[(i + 1) % agents.length];
            const c = agents[(i + 2) % agents.length];
            const pa = posMap.get(a.id);
            const pb = b ? posMap.get(b.id) : null;
            const pc = c ? posMap.get(c.id) : null;
            if (!pa) return null;
            return (
              <g key={`base-${a.id}`}>
                {pb && b.id !== a.id && (
                  <line
                    x1={pa.x}
                    y1={pa.y}
                    x2={pb.x}
                    y2={pb.y}
                    stroke="rgba(148, 163, 184, 0.16)"
                    strokeWidth="0.35"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                {pc && c.id !== a.id && (
                  <line
                    x1={pa.x}
                    y1={pa.y}
                    x2={pc.x}
                    y2={pc.y}
                    stroke="rgba(148, 163, 184, 0.1)"
                    strokeWidth="0.3"
                    strokeDasharray="1.5 1.5"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
              </g>
            );
          })}

          {/* Active task negotiation / execution links */}
          {activeEdges.map((edge) => (
            <line
              key={edge.key}
              x1={edge.x1}
              y1={edge.y1}
              x2={edge.x2}
              y2={edge.y2}
              stroke={edge.mode === "working" ? "rgba(56, 189, 248, 0.72)" : "rgba(240, 173, 78, 0.68)"}
              strokeWidth="1.4"
              strokeDasharray={edge.mode === "bidding" ? "4 3" : undefined}
              vectorEffect="non-scaling-stroke"
            />
          ))}

          {/* Selected node radar halo */}
          {selPos && (
            <ellipse
              cx={selPos.x}
              cy={selPos.y}
              rx="10"
              ry="14"
              fill="rgba(240, 173, 78, 0.08)"
              stroke="rgba(240, 173, 78, 0.3)"
              strokeWidth="0.8"
              vectorEffect="non-scaling-stroke"
            />
          )}
        </svg>

        {agents.map((a) => {
          const p = posMap.get(a.id) ?? { x: a.x, y: a.y };
          const isSelected = a.id === selected?.id;
          return (
            <button
              key={a.id}
              type="button"
              className={`mesh-node status-${a.status}${isSelected ? " on" : ""}`}
              style={{ left: `${p.x}%`, top: `${p.y}%` }}
              onClick={() => onSelect(a.id)}
            >
              <span className="mesh-node-title">
                <span className={`node-dot ${a.status}`} />
                {a.name}
              </span>
              <small>
                {a.status}
                {a.source === "external" ? " · live" : ""}
              </small>
            </button>
          );
        })}
      </div>

      {selected && (
        <div className="inspector-bar">
          <div className="row">
            <div>
              <strong style={{ fontSize: 13 }}>{selected.name}</strong>
              {selected.source === "external" && <span className="live-tag">LIVE API</span>}
              {selected.identityVerified && (
                <span
                  className="id-tag"
                  title={selected.keyFingerprint ? `Ed25519 ${selected.keyFingerprint}` : "Ed25519 verified"}
                >
                  ID ✓
                </span>
              )}
              <span className="mono" style={{ marginLeft: 8 }}>
                {selected.maker} · {selected.role}
                {selected.reputation != null ? ` · ★ ${selected.reputation.toFixed(1)}` : ""}
              </span>
            </div>
            <span className={`status-pill ${selected.status === "idle" ? "" : selected.status}`}>
              {selected.status}
            </span>
          </div>
          {selected.capabilities?.length ? (
            <div className="cap-chips" style={{ margin: "8px 0 0" }}>
              {selected.capabilities.map((c) => (
                <span key={c} className="cap-chip static">
                  {c}
                </span>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
