import {
  CircleGeometry, Color, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, ShaderMaterial, TorusGeometry, Vector3,
  type MeshStandardMaterial,
} from "three";
import { MODELS } from "./machines";
import { BUILD, type Moves } from "./fleet";
import type { RobotId } from "./robots";
import { createStage, ease, ORANGE, type Stage } from "./stage";

export interface MapAgent { id: string; x: number; y: number; model: string; busy: boolean; dim: boolean; off: boolean }
export interface MapLink { from: string; to: string; kind: "ask" | "bid" | "won" }
export interface MeshMap {
  update(agents: MapAgent[], links: MapLink[], selectedId: string | null): void;
  /** Colour the floor */
  tone(colour: string): void;
  /** Look at one robot, or at everyone. `side` is how many pixels on the right are covered by a panel. */
  look(id: string | null, side: number): void;
  /** Nearer (above 1) or further away */
  zoom(by: number): void;
  /** Back to the first view */
  reset(): void;
  dispose(): void;
}
/** Called every frame with where an agent stands on screen, and how tall it is there. */
type Place = (id: string, x: number, y: number, height: number) => void;

/** The floor the robots spread over: wide on a computer, deep on a phone, shallow in the strip on a job's page. */
const floorFor = (aspect: number) => (aspect < 0.95 ? { wide: 7.6, deep: 9.4 } : aspect < 1.5 ? { wide: 10.4, deep: 8.2 } : aspect > 2.6 ? { wide: 9.4, deep: 3.2 } : { wide: 12.4, deep: 7.4 });
/** Our own robots were made for a stage of their own, so bring them to one size. */
const SIZE: Record<RobotId, [scale: number, height: number]> = {
  harbor: [0.5, 1.7], atlas: [0.72, 2.4], kite: [0.84, 1.8], forge: [0.66, 2], nimbus: [0.7, 2.4],
  sable: [0.86, 1.5], juno: [0.74, 1.7], reef: [0.84, 1.9],
};
const isOurs = (model: string): model is RobotId => model in SIZE;

/** How each model gets about. The rest stay where they are: arms, and agents that are only software. */
const GAIT: Record<string, "walk" | "roll" | "fly" | "act"> = {
  kite: "walk", nimbus: "fly", reef: "fly", crazyflie: "fly", sable: "roll", juno: "roll", turtlebot4: "roll", osr: "roll", openbot: "roll",
  atlas: "act", harbor: "act",
};
const PACE = { walk: 1.15, roll: 0.75, fly: 1.35, act: 0 };
const smooth = (x: number) => { const k = Math.min(Math.max(x, 0), 1); return k * k * (3 - 2 * k); };

/** A line between two robots that follows them as they move: the curve is worked out on the graphics card. */
function arc() {
  const material = new ShaderMaterial({
    transparent: true, side: DoubleSide,
    uniforms: {
      uA: { value: new Vector3() }, uB: { value: new Vector3() }, uReach: { value: 0 }, uDeal: { value: 0 }, uTime: { value: 0 },
      uInk: { value: new Color(0x0a0a0a) }, uHot: { value: ORANGE },
    },
    vertexShader: `
      uniform vec3 uA, uB; varying float vAt;
      void main() {
        vAt = position.y + 0.5;
        vec3 mid = (uA + uB) * 0.5; mid.y = max(uA.y, uB.y) + 0.35 + distance(uA, uB) * 0.14;
        vec3 at = mix(mix(uA, mid, vAt), mix(mid, uB, vAt), vAt);
        vec3 way = normalize(mix(mid - uA, uB - mid, vAt) + vec3(0.0001));
        vec3 across = normalize(cross(way, vec3(0.0, 1.0, 0.001))), up = cross(across, way);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(at + across * position.x + up * position.z, 1.0);
      }`,
    fragmentShader: `
      uniform float uReach, uDeal, uTime; uniform vec3 uInk, uHot; varying float vAt;
      void main() {
        if (vAt > uReach) discard;
        float dash = step(0.45, fract(vAt * 18.0 - uTime * 0.9));
        if (uDeal < 0.5 && dash < 0.5) discard;
        float coin = smoothstep(0.84, 1.0, fract(vAt * 2.0 - uTime * 0.6));
        gl_FragColor = vec4(mix(uInk, mix(uHot, uInk, coin), uDeal), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new Mesh(new CylinderGeometry(0.03, 0.03, 1, 8, 56, true), material);
  mesh.frustumCulled = false;
  return mesh;
}

interface Stand {
  group: Group; accent: MeshStandardMaterial; height: number; scale: number; model: string;
  tick(t: number, x: number, y: number): void;
  moves?: Moves;
  /** Where it belongs, 0 to 1 across the floor each way */
  u: number; v: number;
  goal: Vector3; base: Vector3; face: number; heat: number;
  /** Its own clock, how far round its path it is, how lively it is, and since when it has had a job */
  clock: number; run: number; life: number; won: number;
  /** Who it is working for, and whether it is talking to someone */
  boss: string | null; talking: boolean; beam?: Mesh<CylinderGeometry, MeshBasicMaterial>;
  busy: boolean; dim: boolean; off: boolean;
}

function build(model: string): Pick<Stand, "group" | "accent" | "height" | "scale" | "tick" | "moves"> {
  if (isOurs(model)) {
    const robot = BUILD[model]();
    return { group: robot.group, accent: robot.accent, scale: SIZE[model][0], height: SIZE[model][1], tick: robot.tick, moves: robot.moves };
  }
  const made = (MODELS[model] ?? MODELS.turtlebot4)();
  return { ...made, scale: 1, height: 2, tick: (t) => made.tick(t) };
}

/** The mesh in 3D: every agent where it stands, and a line for every price asked, named or agreed. */
export function createMeshMap(host: HTMLElement, place: Place): MeshMap {
  const stands = new Map<string, Stand>();
  let lines: { mesh: ReturnType<typeof arc>; kind: MapLink["kind"]; reach: number; a: Stand; b: Stand }[] = [];
  // The camera: turned by dragging, moved closer with the buttons, and drawn to whoever is chosen.
  let yaw = 0, yawTo = 0, near = 1, nearTo = 1, cover = 0, coverTo = 0, focus: string | null = null, dragging = false;
  const eye = new Vector3(), aim = new Vector3(), before = new Vector3(), way = new Vector3();
  let drawn = "", chosen: string | null = null, asking: string | null = null;
  let shown: MapLink[] = [], floorNow = floorFor(1.5);
  const at = new Vector3(), top = new Vector3();
  let now = 0;
  const ink = new Color(0x0a0a0a);

  const ring = new Mesh(new TorusGeometry(1.25, 0.05, 12, 80), new MeshBasicMaterial({ color: ORANGE, toneMapped: false }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  // Spreads under a robot that has just been given a job.
  const splash = new Mesh(new CircleGeometry(1, 72), new MeshBasicMaterial({ color: ORANGE, toneMapped: false, transparent: true, depthWrite: false }));
  splash.rotation.x = -Math.PI / 2;
  splash.position.y = 0.012;
  splash.visible = false;

  const stage: Stage = createStage(host, ({ camera, size, look, floor, still }, t, dt) => {
    const strip = size.w / size.h > 2.6;
    const aspect = (size.w - Math.min(coverTo, size.w * 0.5)) / size.h; // of the part that can be seen
    const want = floorFor(aspect);
    if (want.wide !== floorNow.wide) { floorNow = want; settle(); }
    const far = Math.max((want.wide + 4.4) / 2 / (0.2867 * aspect), want.deep * (strip ? 2.9 : 1.85));
    const speed = still ? 99 : 3.2;
    yaw = ease(yaw, yawTo + (still || dragging ? 0 : Math.sin(t * 0.11) * 0.07), dragging ? 16 : 2.4, dt);
    cover = ease(cover, Math.min(coverTo, size.w * 0.5), speed, dt);
    const seen = focus ? stands.get(focus) : undefined;
    near = ease(near, nearTo * (seen ? (focus === chosen ? 1.5 : 1.15) : 1), speed, dt);
    aim.lerp(seen ? way.copy(seen.group.position).setY(seen.height * 0.45) : way.set(0, strip ? 0.95 : 0.7, 0.35), 1 - Math.exp(-speed * dt));
    const away = far / near, turn = yaw + look.x * 0.05;
    eye.set(Math.sin(turn) * away * 0.79, away * 0.62 + look.y * 0.4, Math.cos(turn) * away * 0.79);
    camera.position.copy(eye).add(aim).setY(eye.y + aim.y - 0.7);
    if (cover > 1) camera.setViewOffset(size.w, size.h, cover / 2, 0, size.w, size.h); else camera.clearViewOffset();
    camera.lookAt(aim);
    camera.updateMatrixWorld();

    for (const [id, s] of stands) {
      s.base.lerp(s.goal, 1 - Math.exp(-(still ? 99 : 4) * dt));
      move(s, t, dt, still);
      s.group.scale.setScalar(ease(s.group.scale.x, s.scale * (s.off ? 0.62 : s.dim ? 0.74 : id === chosen ? 1.12 : 1), 6, dt));
      s.heat = ease(s.heat, s.busy ? 1 : 0, 5, dt);
      paintStand(s);
      // A machine that is off stands still.
      if (!s.off || still) s.tick(s.clock, look.x * 0.6, look.y * 0.4);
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
      u.uB.value.copy(l.b.group.position).setY(l.b.height * 0.55);
      u.uA.value.copy(l.a.group.position).setY(l.a.height * 0.55);
      u.uReach.value = l.reach;
      u.uTime.value = t;
      u.uDeal.value = l.kind === "won" ? 1 : 0;
      if (l.kind === "ask") u.uInk.value.set(0xa9a9a6); else u.uInk.value.copy(ink);
    }
    for (const s of stands.values()) beam(s, dt);
    const last = [...stands.values()].reduce<Stand | null>((a, s) => (s.won > 0 && (!a || s.won > a.won) ? s : a), null);
    const age = last ? t - last.won : 9;
    splash.visible = !still && age < 1.4;
    if (last && splash.visible) {
      splash.position.x = last.group.position.x;
      splash.position.z = last.group.position.z;
      splash.scale.setScalar(0.4 + smooth(age / 1.4) * 2.6);
      splash.material.opacity = 0.75 * (1 - smooth(age / 1.4));
    }
    now = t;
    const from = asking ? stands.get(asking) : undefined;
    floor.uniforms.uRipple.value = ease(floor.uniforms.uRipple.value, from ? 1 : 0, 4, dt);
    if (from) floor.uniforms.uOrigin.value.copy(from.group.position);
    floor.uniforms.uRadius.value = (t * 3.4) % 13;
  }, { robots: false });
  const paintStand = (s: Stand) => stage.paint(s.accent, s.heat);
  stage.scene.add(ring, splash);

  /**
   * One robot's next step. Idle ones potter about their own spot, ones that are naming a price stand and
   * face who is asking, and ones with a job go back and forth to who they work for.
   */
  function move(s: Stand, t: number, dt: number, still: boolean) {
    const gait = GAIT[s.model], g = s.group;
    s.life = ease(s.life, s.off || still ? 0 : s.busy ? 1 : s.talking ? 0.05 : 0.3, 2, dt);
    // An arm with nothing to do moves slowly.
    s.clock += dt * (gait ? 1 : 0.3 + 0.7 * s.life);
    before.copy(g.position);
    g.position.copy(s.base);
    if (gait && gait !== "act" && !still) {
      const boss = s.busy && s.boss ? stands.get(s.boss) : undefined;
      way.set(0, 0, 0);
      if (boss) way.copy(boss.base).sub(s.base);
      const far = way.length(), trip = far > 1.5;
      // Idle machines on the ground stop for a while now and then.
      const rest = gait === "fly" || s.busy ? 1 : smooth(Math.sin(t * 0.32 + s.u * 19) * 2 + 1.3);
      s.run += dt * PACE[gait] * (trip ? 2.2 / far + 0.25 : 1) * s.life * rest * (s.busy ? 1 : 2);
      const out = 0.5 - 0.5 * Math.cos(s.run), wide = Math.sin(s.run);
      if (trip) {
        way.multiplyScalar(1 / far);
        g.position.addScaledVector(way, out * Math.max(far - 1.9, 0.6));
        g.position.x += -way.z * wide * 0.55;
        g.position.z += way.x * wide * 0.55;
      } else {
        const size = 0.28 + s.life * 0.45;
        g.position.x += wide * size;
        g.position.z += (out - 0.5) * size * 1.3;
      }
    }
    const gone = at.copy(g.position).sub(before).setY(0), speed = dt > 0 ? Math.min(gone.length() / dt, 4) : 0;
    const want = !still && !s.talking && gait && gait !== "act" && speed > 0.08 ? Math.atan2(gone.x, gone.z) : s.face;
    const off = Math.atan2(Math.sin(want - g.rotation.y), Math.cos(want - g.rotation.y));
    g.rotation.y += off * (1 - Math.exp(-(still ? 99 : 4.5) * dt));
    const m = s.moves;
    if (!m || still) return;
    m.power = ease(m.power, gait === "act" ? (s.busy ? 1 : s.off || s.talking || s.model === "harbor" ? 0 : 0.4) : Math.min(speed / 0.6, 1), 3, dt);
    m.bank = ease(m.bank, Math.max(-0.5, Math.min(0.5, off * (gait === "fly" ? -0.7 : -0.12))), 4, dt);
    m.pitch = ease(m.pitch, gait === "fly" ? Math.min(speed * 0.1, 0.26) : 0, 4, dt);
    m.stride += (speed * dt) / 1.6;
    // Kite-3 celebrates a job with a backflip.
    m.flip = s.model === "kite" && s.won > 0 && t - s.won < 1.25 ? (t - s.won) / 1.25 : 0;
  }
  /** A light over the place where a job is being done. */
  function beam(s: Stand, dt: number) {
    const boss = s.busy && s.boss ? stands.get(s.boss) : undefined;
    if (boss && !s.beam) {
      s.beam = new Mesh(new CylinderGeometry(0.2, 0.42, 3.4, 40, 1, true), new MeshBasicMaterial({ color: ORANGE, toneMapped: false, transparent: true, opacity: 0, side: DoubleSide, depthWrite: false }));
      stage.scene.add(s.beam);
    }
    if (!s.beam) return;
    if (boss) s.beam.position.copy(boss.base).setY(1.7);
    s.beam.material.opacity = ease(s.beam.material.opacity, boss ? 0.08 : 0, 3, dt);
  }

  // Drag to turn the map. Up and down still scrolls the page on a phone.
  let grip: { id: number; x: number } | null = null;
  const down = (e: PointerEvent) => { if (e.button === 0) grip = { id: e.pointerId, x: e.clientX }; };
  const drag = (e: PointerEvent) => {
    if (e.pointerId !== grip?.id) return;
    const by = e.clientX - grip.x;
    if (!dragging && Math.abs(by) < 5) return; // a click on a robot is not a drag
    dragging = true;
    grip.x = e.clientX;
    yawTo -= by * 0.006;
    host.classList.add("turning");
    if (stage.still) stage.draw();
  };
  const up = (e: PointerEvent) => {
    if (e.pointerId !== grip?.id) return;
    grip = null;
    if (dragging) setTimeout(() => { dragging = false; host.classList.remove("turning"); });
  };
  host.addEventListener("pointerdown", down);
  window.addEventListener("pointermove", drag);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);

  function clear(s: Stand) {
    stage.scene.remove(s.group);
    s.group.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); });
    s.accent.dispose();
    if (s.beam) { stage.scene.remove(s.beam); s.beam.geometry.dispose(); s.beam.material.dispose(); }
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
      const mesh = arc();
      stage.scene.add(mesh);
      lines.push({ mesh, kind: l.kind, reach: 0, a, b });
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
          s = { ...build(a.model), model: a.model, u, v, goal, face: 0, heat: a.busy ? 1 : 0, busy: a.busy, dim: a.dim, off: a.off, base: goal.clone(), clock: u * 9, run: v * 6, life: 0, won: 0, boss: null, talking: false };
          s.group.position.copy(goal);
          s.group.scale.setScalar(stage.still ? s.scale : 0.01);
          stage.scene.add(s.group);
          stands.set(a.id, s);
        }
        // Robots face whoever they are talking to, but never turn their back on you.
        const partner = links.find((l) => l.to === a.id)?.from ?? links.find((l) => l.from === a.id)?.to;
        const p = agents.find((x) => x.id === partner);
        const face = p ? Math.max(-0.9, Math.min(0.9, (p.x - a.x) / 40)) : (50 - a.x) / 90;
        if (a.busy && !s.busy && now > 0) s.won = now;
        const boss = links.find((l) => l.to === a.id && l.kind === "won")?.from ?? null;
        const talking = !a.busy && links.some((l) => l.kind !== "won" && (l.to === a.id || l.from === a.id));
        Object.assign(s, { u, v, goal, busy: a.busy, dim: a.dim, off: a.off, face, boss, talking });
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
      const is = stage.scene.background as Color;
      if (`#${is.getHexString()}` === colour) return;
      const floor = new Color(colour), dark = floor.getHSL({ h: 0, s: 0, l: 0 }).l < 0.3;
      stage.scene.background = floor; // not .set: the colour is shared with the landing page
      // The robots are charcoal, so on a dark floor they get more light, and what is drawn in ink turns pale.
      stage.scene.environmentIntensity = dark ? 1.45 : 0.62;
      ink.set(dark ? 0xf3eee1 : 0x0a0a0a);
      stage.floor.uniforms.uInk.value.copy(ink);
      if (stage.still) stage.draw();
    },
    look(id, side) { focus = id; coverTo = side; if (stage.still) stage.draw(); },
    zoom(by) { nearTo = Math.min(2.2, Math.max(0.75, nearTo * by)); if (stage.still) stage.draw(); },
    reset() { yawTo = Math.round(yaw / (Math.PI * 2)) * Math.PI * 2; nearTo = 1; if (stage.still) stage.draw(); },
    dispose() {
      host.removeEventListener("pointerdown", down);
      window.removeEventListener("pointermove", drag);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      clearLines();
      for (const s of stands.values()) clear(s);
      ring.geometry.dispose();
      ring.material.dispose();
      splash.geometry.dispose();
      splash.material.dispose();
      stage.dispose();
    },
  };
}
