import { Color, Group, Mesh, MeshBasicMaterial, TorusGeometry, Vector3, type MeshStandardMaterial } from "three";
import { MODELS } from "./machines";
import { BUILD } from "./fleet";
import type { RobotId } from "./robots";
import { createStage, ease, ORANGE, type Stage } from "./stage";
import { link } from "./story";

export interface MapAgent { id: string; x: number; y: number; model: string; busy: boolean; dim: boolean; off: boolean }
export interface MapLink { from: string; to: string; kind: "ask" | "bid" | "won" }
export interface MeshMap {
  update(agents: MapAgent[], links: MapLink[], selectedId: string | null): void;
  /** Colour the floor */
  tone(colour: string): void;
  dispose(): void;
}
/** Called every frame with where an agent stands on screen, and how tall it is there. */
type Place = (id: string, x: number, y: number, height: number) => void;

/** The floor the robots spread over: wide on a computer, deep on a phone. */
const floorFor = (aspect: number) => (aspect < 1.2 ? { wide: 7.6, deep: 9.4 } : { wide: 12.4, deep: 7.4 });
/** Our own robots were made for a stage of their own, so bring them to one size. */
const SIZE: Record<RobotId, [scale: number, height: number]> = {
  harbor: [0.5, 1.7], atlas: [0.72, 2.4], kite: [0.84, 1.8], forge: [0.66, 2], nimbus: [0.7, 2.4],
  sable: [0.86, 1.5], juno: [0.74, 1.7], reef: [0.84, 1.9],
};
const isOurs = (model: string): model is RobotId => model in SIZE;

interface Stand {
  group: Group; accent: MeshStandardMaterial; height: number; scale: number; model: string;
  tick(t: number, x: number, y: number): void;
  /** Where it belongs, 0 to 1 across the floor each way */
  u: number; v: number;
  goal: Vector3; face: number; heat: number; busy: boolean; dim: boolean; off: boolean;
}

function build(model: string): Pick<Stand, "group" | "accent" | "height" | "scale" | "tick"> {
  if (isOurs(model)) {
    const robot = BUILD[model]();
    return { group: robot.group, accent: robot.accent, scale: SIZE[model][0], height: SIZE[model][1], tick: robot.tick };
  }
  const made = (MODELS[model] ?? MODELS.turtlebot4)();
  return { ...made, scale: 1, height: 2, tick: (t) => made.tick(t) };
}

/** The mesh in 3D: every agent where it stands, and a line for every price asked, named or agreed. */
export function createMeshMap(host: HTMLElement, place: Place): MeshMap {
  const stands = new Map<string, Stand>();
  let lines: { mesh: ReturnType<typeof link>; kind: MapLink["kind"]; reach: number }[] = [];
  let drawn = "", chosen: string | null = null, asking: string | null = null;
  let shown: MapLink[] = [], floorNow = floorFor(1.5);
  const at = new Vector3(), top = new Vector3();

  const ring = new Mesh(new TorusGeometry(1.25, 0.05, 12, 80), new MeshBasicMaterial({ color: ORANGE, toneMapped: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;

  const stage: Stage = createStage(host, ({ camera, size, look, floor, still }, t, dt) => {
    const aspect = size.w / size.h;
    const want = floorFor(aspect);
    if (want.wide !== floorNow.wide) { floorNow = want; settle(); }
    const far = Math.max((want.wide + 4.4) / 2 / (0.2867 * aspect), want.deep * 1.85);
    camera.position.set(look.x * 0.9, far * 0.62 + look.y * 0.4, far * 0.79);
    camera.lookAt(0, 0.7, 0.35);
    camera.updateMatrixWorld();

    for (const [id, s] of stands) {
      const speed = still ? 99 : 4;
      s.group.position.x = ease(s.group.position.x, s.goal.x, speed, dt);
      s.group.position.z = ease(s.group.position.z, s.goal.z, speed, dt);
      s.group.rotation.y = ease(s.group.rotation.y, s.face, 3, dt);
      s.group.scale.setScalar(ease(s.group.scale.x, s.scale * (s.off ? 0.62 : s.dim ? 0.74 : id === chosen ? 1.12 : 1), 6, dt));
      s.heat = ease(s.heat, s.busy ? 1 : 0, 5, dt);
      paintStand(s);
      // A machine that is off stands still.
      if (!s.off || still) s.tick(t + s.goal.x, look.x * 0.6, look.y * 0.4);
      const foot = stage.toScreen(at.copy(s.group.position)), head = stage.toScreen(top.copy(s.group.position).setY(s.height));
      place(id, foot.x, foot.y, foot.y - head.y);
    }
    const on = chosen ? stands.get(chosen) : undefined;
    ring.visible = !!on;
    if (on) ring.position.set(on.group.position.x, 0.03, on.group.position.z);
    ring.scale.setScalar(1 + (still ? 0 : Math.sin(t * 2.4) * 0.03));

    for (const l of lines) {
      l.reach = ease(l.reach, 1, 4, dt);
      const u = l.mesh.material.uniforms;
      u.uReach.value = l.reach;
      u.uTime.value = t;
      u.uDeal.value = l.kind === "won" ? 1 : 0;
      u.uInk.value.set(l.kind === "ask" ? 0xa9a9a6 : 0x0a0a0a);
    }
    const from = asking ? stands.get(asking) : undefined;
    floor.uniforms.uRipple.value = ease(floor.uniforms.uRipple.value, from ? 1 : 0, 4, dt);
    if (from) floor.uniforms.uOrigin.value.copy(from.group.position);
    floor.uniforms.uRadius.value = (t * 3.4) % 13;
  }, { robots: false });
  const paintStand = (s: Stand) => stage.paint(s.accent, s.heat);
  stage.scene.add(ring);

  function clear(s: Stand) {
    stage.scene.remove(s.group);
    s.group.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); });
    s.accent.dispose();
  }
  const clearLines = () => {
    for (const { mesh } of lines) { stage.scene.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); }
    lines = [];
  };

  /** Put everyone in place on the floor, and draw the lines between them again. */
  function settle() {
    for (const s of stands.values()) s.goal.set((s.u - 0.5) * floorNow.wide, 0, (s.v - 0.5) * floorNow.deep);
    clearLines();
    for (const l of shown) {
      const a = stands.get(l.from), b = stands.get(l.to);
      if (!a || !b || a === b) continue;
      const mesh = link(b.goal.clone().setY(b.height * 0.55), a.goal.clone().setY(a.height * 0.55), 0.9);
      stage.scene.add(mesh);
      lines.push({ mesh, kind: l.kind, reach: 0 });
    }
  }

  return {
    update(agents, links, selectedId) {
      chosen = selectedId;
      shown = links;
      // Spread the group out to fill the floor, however it is placed.
      const span = (key: "x" | "y") => {
        const all = agents.map((a) => a[key]), low = Math.min(...all), wide = Math.max(...all) - low;
        return (n: number) => (wide < 5 ? 0.5 : (n - low) / wide);
      };
      const across = span("x"), along = span("y");
      asking = links.find((l) => l.kind === "ask")?.from ?? null;
      const here = new Set(agents.map((a) => a.id));
      for (const [id, s] of stands) if (!here.has(id)) { clear(s); stands.delete(id); }
      for (const a of agents) {
        let s = stands.get(a.id);
        if (s && s.model !== a.model) { clear(s); s = undefined; }
        const u = across(a.x), v = along(a.y);
        const goal = new Vector3((u - 0.5) * floorNow.wide, 0, (v - 0.5) * floorNow.deep);
        if (!s) {
          s = { ...build(a.model), model: a.model, u, v, goal, face: 0, heat: a.busy ? 1 : 0, busy: a.busy, dim: a.dim, off: a.off };
          s.group.position.copy(goal);
          s.group.scale.setScalar(stage.still ? s.scale : 0.01);
          stage.scene.add(s.group);
          stands.set(a.id, s);
        }
        // Robots face whoever they are talking to, but never turn their back on you.
        const partner = links.find((l) => l.to === a.id)?.from ?? links.find((l) => l.from === a.id)?.to;
        const p = agents.find((x) => x.id === partner);
        const face = p ? Math.max(-0.9, Math.min(0.9, (p.x - a.x) / 40)) : (50 - a.x) / 90;
        Object.assign(s, { u, v, goal, busy: a.busy, dim: a.dim, off: a.off, face });
      }
      // Lines keep still while only prices change.
      const sign = links.map((l) => `${l.from}>${l.to}:${l.kind}`).join() + agents.map((a) => `${a.id}${a.x},${a.y}`).join();
      if (sign !== drawn) {
        drawn = sign;
        settle();
      }
      if (stage.still) stage.draw();
    },
    tone(colour) {
      const now = stage.scene.background as Color;
      if (`#${now.getHexString()}` === colour) return;
      stage.scene.background = new Color(colour); // not .set: the colour is shared with the landing page
      if (stage.still) stage.draw();
    },
    dispose() {
      clearLines();
      for (const s of stands.values()) clear(s);
      ring.geometry.dispose();
      ring.material.dispose();
      stage.dispose();
    },
  };
}
