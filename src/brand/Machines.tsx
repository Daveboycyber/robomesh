import type { ReactNode } from "react";
import type { Agent } from "@/types";

/* Isometric drawing kit. Units are px; z is up; the light comes from the upper left. */
const C = 0.866;
const p = (x: number, y: number, z = 0) =>
  `${((x - y) * C).toFixed(1)},${((x + y) * 0.5 - z).toFixed(1)}`;

type BoxProps = {
  x: number; y: number; z?: number;
  w: number; d: number; h: number;
  hot?: boolean;
};

function Box({ x, y, z = 0, w, d, h, hot }: BoxProps) {
  const X = x + w, Y = y + d, Z = z + h;
  return (
    <g className={hot ? "iso hot" : "iso"}>
      <polygon className="f-l" points={[p(x, Y, z), p(X, Y, z), p(X, Y, Z), p(x, Y, Z)].join(" ")} />
      <polygon className="f-r" points={[p(X, Y, z), p(X, y, z), p(X, y, Z), p(X, Y, Z)].join(" ")} />
      <polygon className="f-t" points={[p(x, y, Z), p(X, y, Z), p(X, Y, Z), p(x, Y, Z)].join(" ")} />
    </g>
  );
}

/** Circle lying flat at height z. */
function Disc({ x, y, z = 0, r, cls }: { x: number; y: number; z?: number; r: number; cls: string }) {
  const [cx, cy] = p(x, y, z).split(",");
  return <ellipse className={cls} cx={cx} cy={cy} rx={r * 1.22} ry={r * 0.71} />;
}

const Line = ({ a, b, cls = "wire" }: { a: string; b: string; cls?: string }) => (
  <path className={cls} d={`M${a}L${b}`} />
);

function Mover() {
  return (
    <>
      <Disc x={0} y={0} r={36} cls="shade" />
      <Box x={-26} y={-18} z={2} w={52} d={36} h={5} />
      <Box x={-30} y={-21} z={7} w={60} d={42} h={11} />
      <Box x={-30} y={-21} z={18} w={10} d={42} h={26} />
      <Box x={-14} y={-16} z={18} w={36} d={32} h={22} hot />
      <Line a={p(-14, 0, 40)} b={p(22, 0, 40)} cls="seam" />
    </>
  );
}

function Drone() {
  const arms: [number, number][] = [[-24, -24], [24, -24], [-24, 24], [24, 24]];
  return (
    <>
      <Disc x={0} y={0} r={22} cls="shade" />
      <Line a={p(0, 0, 2)} b={p(0, 0, 40)} cls="drop" />
      {arms.map(([x, y]) => <Line key={`${x}${y}`} a={p(0, 0, 52)} b={p(x, y, 54)} cls="limb" />)}
      <Box x={-11} y={-11} z={44} w={22} d={22} h={12} hot />
      {arms.map(([x, y]) => <Disc key={`r${x}${y}`} x={x} y={y} z={56} r={15} cls="rotor" />)}
    </>
  );
}

function Courier() {
  return (
    <>
      <Disc x={0} y={0} r={30} cls="shade" />
      {[-18, 0, 18].map((x) => <Disc key={x} x={x} y={19} z={5} r={6} cls="wheel" />)}
      <Box x={-26} y={-16} z={7} w={52} d={32} h={20} />
      <Box x={-26} y={-16} z={27} w={52} d={32} h={6} hot />
      <Line a={p(-22, -12, 33)} b={p(-22, -12, 66)} />
      <polygon className="flag" points={[p(-22, -12, 66), p(-8, -12, 61), p(-22, -12, 55)].join(" ")} />
    </>
  );
}

function Arm() {
  const a = p(0, 0, 20), b = p(-16, 4, 58), c = p(22, 4, 74), d = p(34, 8, 46);
  const dot = (s: string, r: number, cls: string) => {
    const [cx, cy] = s.split(",");
    return <circle className={cls} cx={cx} cy={cy} r={r} />;
  };
  return (
    <>
      <Disc x={0} y={0} r={30} cls="shade" />
      <Box x={-22} y={-22} w={44} d={44} h={8} />
      <Box x={-13} y={-13} z={8} w={26} d={26} h={10} />
      <path className="limb-edge" d={`M${a}L${b}L${c}L${d}`} />
      <path className="limb-hot" d={`M${a}L${b}L${c}L${d}`} />
      {dot(a, 6, "joint")}{dot(b, 6, "joint")}{dot(c, 5, "joint")}{dot(d, 4, "joint")}
    </>
  );
}

function Crane() {
  return (
    <>
      <g transform="translate(0 -4) scale(0.8)">
      <Disc x={0} y={0} r={42} cls="shade" />
      <Box x={-34} y={-24} w={6} d={6} h={74} />
      <Box x={28} y={-24} w={6} d={6} h={74} />
      <Box x={-34} y={18} w={6} d={6} h={74} />
      <Line a={p(-12, 0, 74)} b={p(-12, 0, 44)} />
      <Line a={p(12, 0, 74)} b={p(12, 0, 44)} />
      <Box x={-20} y={-10} z={24} w={40} d={20} h={20} hot />
      <Box x={28} y={18} w={6} d={6} h={74} />
      <Box x={-38} y={-26} z={74} w={76} d={8} h={7} />
      <Box x={-38} y={18} z={74} w={76} d={8} h={7} />
      </g>
    </>
  );
}

function Unit() {
  return (
    <>
      <Disc x={0} y={0} r={26} cls="shade" />
      <Box x={-20} y={-20} w={40} d={40} h={26} />
      <Box x={-12} y={-12} z={26} w={24} d={24} h={14} hot />
      <Line a={p(0, 0, 40)} b={p(0, 0, 60)} />
    </>
  );
}

function Rover() {
  const wheels = (y: number) => [-24, 0, 24].map((x) => (
    <g key={`${x}${y}`}><Box x={x - 7} y={y - 3} z={0} w={14} d={7} h={13} /></g>
  ));
  return (
    <>
      <Disc x={0} y={0} r={34} cls="shade" />
      {wheels(-22)}
      <Box x={-24} y={-15} z={14} w={48} d={30} h={12} hot />
      {wheels(22)}
      <Line a={p(14, -8, 26)} b={p(14, -8, 58)} cls="limb" />
      <Box x={8} y={-14} z={56} w={12} d={14} h={9} />
    </>
  );
}

function DiscBot() {
  const [cx, cy] = p(0, 0, 4).split(",").map(Number);
  return (
    <>
      <Disc x={0} y={0} r={30} cls="shade" />
      <path className="drum" d={`M${cx - 33} ${cy - 12}v12a33 19 0 0 0 66 0v-12`} />
      <Disc x={0} y={0} z={16} r={27} cls="drum-top" />
      <Line a={p(-12, -12, 16)} b={p(-12, -12, 46)} />
      <Line a={p(12, -12, 16)} b={p(12, -12, 46)} />
      <Line a={p(-12, 12, 16)} b={p(-12, 12, 46)} />
      <Line a={p(12, 12, 16)} b={p(12, 12, 46)} />
      <Box x={-15} y={-15} z={46} w={30} d={30} h={7} hot />
    </>
  );
}

/** Software with no body: stacked plates, the top one lit. */
function AgentStack() {
  return (
    <>
      <Disc x={0} y={0} r={28} cls="shade" />
      {[0, 17, 34].map((z) => <Box key={z} x={-21} y={-21} z={z} w={42} d={42} h={7} hot={z === 34} />)}
      <Line a={p(-9, -4, 41)} b={p(3, -4, 41)} cls="seam" />
      <Line a={p(-9, 5, 41)} b={p(10, 5, 41)} cls="seam" />
    </>
  );
}

const MACHINES: Record<NonNullable<Agent["look"]>, () => ReactNode> = {
  mover: Mover, drone: Drone, courier: Courier, arm: Arm, crane: Crane, unit: Unit,
  rover: Rover, disc: DiscBot, agent: AgentStack,
};

/** Choose a body from what the agent can do, so newly registered agents get one too. */
type Drawn = Pick<Agent, "capabilities" | "look">;

export function machineKind(agent: Drawn): NonNullable<Agent["look"]> {
  if (agent.look && agent.look in MACHINES) return agent.look;
  const has = (...caps: string[]) => caps.some((c) => agent.capabilities.includes(c));
  if (has("aerial")) return "drone";
  if (has("heavy-lift", "container")) return "crane";
  if (has("assemble", "tool-change")) return "arm";
  if (has("package", "doorstep")) return "courier";
  if (has("lift", "pallet")) return "mover";
  return "unit";
}

export function Machine({ agent }: { agent: Drawn }) {
  const Body = MACHINES[machineKind(agent)];
  return <g className="machine"><Body /></g>;
}

export function MachineIcon({ agent, size = 44 }: { agent: Drawn; size?: number }) {
  return (
    <svg className="machine-icon" width={size} height={size} viewBox="-64 -92 128 128" aria-hidden="true">
      <Machine agent={agent} />
    </svg>
  );
}
