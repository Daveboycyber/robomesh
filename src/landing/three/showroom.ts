import { CircleGeometry, Fog, Group, Mesh, MeshBasicMaterial, RingGeometry } from "three";
import { MODELS } from "./machines";
import { createStage, ease, ORANGE, PAGE, paint } from "./stage";

export interface Showroom { choose(index: number): void; dispose(): void }

const RADIUS = 6.2;

/**
 * Open machines in a wide circle on the dotted floor. The chosen one comes round to the orange spot at the
 * front, grows and goes orange; the others fade into the page behind it. Drag to bring the next one round.
 */
export function createShowroom(host: HTMLElement, ids: string[], picked: (index: number) => void): Showroom {
  const step = (Math.PI * 2) / ids.length;
  let chosen = 0, angle = 0, goal = 0, since = 9, grabbed: { x: number; from: number; moved: boolean } | null = null;

  const ring = new Group();
  ring.position.z = -RADIUS;
  const stands = ids.map((id, i) => {
    const model = MODELS[id](), spot = new Group();
    spot.position.set(Math.sin(i * step) * RADIUS, 0, Math.cos(i * step) * RADIUS);
    spot.rotation.y = i * step;
    spot.add(model.group);
    ring.add(spot);
    return { model, spot, heat: i === 0 ? 1 : 0, turn: 0 };
  });
  const orange = new MeshBasicMaterial({ color: ORANGE, toneMapped: false, fog: false });
  const pool = new Mesh(new CircleGeometry(1.85, 96), orange), rim = new Mesh(new RingGeometry(2.02, 2.05, 120), orange);
  for (const flat of [pool, rim]) { flat.rotation.x = -Math.PI / 2; flat.position.y = -0.01; }

  const stage = createStage(host, ({ camera, size, look, floor }, t, dt) => {
    since += dt;
    if (!grabbed) angle = ease(angle, goal, 4.5, dt);
    ring.rotation.y = angle;
    stands.forEach((s, i) => {
      const on = i === chosen;
      s.heat = ease(s.heat, on ? 1 : 0, 6, dt);
      paint(s.model.accent, s.heat);
      s.model.group.scale.setScalar(1 + s.heat * 0.22);
      s.turn = on ? s.turn + dt * 0.35 : ease(s.turn, 0, 4, dt);
      s.model.group.rotation.y = (-0.5 + Math.sin(s.turn) * 0.7) * s.heat;
      // The far side of the circle is behind the fog, so it need not be drawn.
      s.spot.visible = Math.cos(i * step + angle) > -0.2;
      if (s.spot.visible) s.model.tick(t);
    });
    // The spot opens again under each new machine, and a ripple runs out from it.
    const open = stage.still ? 1 : 1 - Math.pow(1 - Math.min(since / 0.7, 1), 3);
    pool.scale.setScalar(0.72 + 0.28 * open);
    rim.scale.setScalar(0.72 + 0.28 * open);
    floor.uniforms.uRipple.value = Math.max(0, 1 - since / 1.6);
    floor.uniforms.uRadius.value = Math.min(since, 2) * 5;
    const far = Math.max(1, 1.0 / (size.w / size.h));
    camera.position.set(look.x * 0.5, 3.3 + look.y * 0.25, 10.2 * far);
    camera.lookAt(0, 1.05, 0);
    fog.near = camera.position.z + 0.6;
    fog.far = camera.position.z + 9;
  }, { robots: false });
  const fog = new Fog(PAGE, 11, 20);
  stage.scene.fog = fog;
  stage.scene.add(ring, pool, rim);

  /** Turn the shorter way round to bring a machine to the front. */
  function face(index: number) {
    const want = -index * step, full = Math.PI * 2;
    goal = want + Math.round((angle - want) / full) * full;
  }
  function take(index: number) { if (index !== chosen) since = 0; chosen = index; }
  const nearest = () => ((Math.round(-angle / step) % ids.length) + ids.length) % ids.length;
  const size = () => Math.max(host.clientWidth, 320);

  const down = (e: PointerEvent) => { grabbed = { x: e.clientX, from: angle, moved: false }; host.setPointerCapture(e.pointerId); };
  const move = (e: PointerEvent) => {
    if (!grabbed) return;
    const by = e.clientX - grabbed.x;
    if (Math.abs(by) > 4) grabbed.moved = true;
    angle = goal = grabbed.from + (by / size()) * 2.2;
    const near = nearest();
    if (near !== chosen) { take(near); picked(near); }
    if (stage.still) stage.draw();
  };
  const up = (e: PointerEvent) => {
    if (!grabbed) return;
    // A tap on the left or right side brings the neighbour round.
    if (!grabbed.moved && e.type === "pointerup") {
      const side = (e.clientX - host.getBoundingClientRect().left) / size();
      if (side < 0.3 || side > 0.7) { take((chosen + (side < 0.3 ? -1 : 1) + ids.length) % ids.length); picked(chosen); }
    }
    grabbed = null;
    face(chosen);
    if (stage.still) stage.draw();
  };
  host.addEventListener("pointerdown", down);
  host.addEventListener("pointermove", move);
  host.addEventListener("pointerup", up);
  host.addEventListener("pointercancel", up);

  return {
    choose(index) { take(index); face(index); if (stage.still) stage.draw(); },
    dispose() {
      host.removeEventListener("pointerdown", down);
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerup", up);
      host.removeEventListener("pointercancel", up);
      for (const s of stands) s.model.accent.dispose();
      ring.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); });
      pool.geometry.dispose(); rim.geometry.dispose(); orange.dispose();
      stage.dispose();
    },
  };
}
