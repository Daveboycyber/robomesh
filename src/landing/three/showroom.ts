import { CylinderGeometry, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, TorusGeometry } from "three";
import { MODELS } from "./machines";
import { add, black, rod } from "./robots";
import { createStage, ease, paint } from "./stage";

export interface Showroom { choose(index: number): void; dispose(): void }

const RADIUS = 4.5;

/** A turntable of machines. The one in front rises, turns and goes orange. Drag to spin the table. */
export function createShowroom(host: HTMLElement, ids: string[], picked: (index: number) => void): Showroom {
  const step = (Math.PI * 2) / ids.length;
  let chosen = 0, angle = 0, goal = 0, grabbed: { x: number; from: number; moved: boolean } | null = null;

  const table = new Group();
  const top = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 });
  const plinth = new MeshStandardMaterial({ color: 0xe4e4e1, roughness: 0.6 });
  const disc = add(table, new CylinderGeometry(RADIUS + 1.55, RADIUS + 1.55, 0.22, 128), top, 0, 0.11);
  disc.castShadow = false;
  add(table, new TorusGeometry(RADIUS + 1.55, 0.06, 12, 160), black, 0, 0.2).rotation.x = Math.PI / 2;
  add(table, rod(RADIUS - 1.5, 0.03, 96), black, 0, 0.225).castShadow = false;
  const marks = new InstancedMesh(new CylinderGeometry(0.028, 0.028, 0.02, 10), black, 96);
  for (let i = 0; i < 96; i++) {
    const at = (i / 96) * Math.PI * 2;
    marks.setMatrixAt(i, new Matrix4().makeTranslation(Math.sin(at) * (RADIUS + 1.3), 0.228, Math.cos(at) * (RADIUS + 1.3)));
  }
  table.add(marks);

  const stands = ids.map((id, i) => {
    const model = MODELS[id](), spot = new Group(), lift = new Group();
    spot.position.set(Math.sin(i * step) * RADIUS, 0.22, Math.cos(i * step) * RADIUS);
    spot.rotation.y = i * step;
    const base = new MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.6 });
    const drum = add(spot, rod(1.22, 0.2, 72), base, 0, 0.1);
    add(spot, rod(1.05, 0.02, 72), plinth, 0, 0.21).castShadow = false;
    lift.position.y = 0.22;
    lift.add(model.group);
    spot.add(lift);
    table.add(spot);
    return { model, lift, base, drum, heat: i === 0 ? 1 : 0, turn: 0 };
  });

  const stage = createStage(host, ({ camera, size, look, floor }, t, dt) => {
    if (!grabbed) angle = ease(angle, goal, 5, dt);
    table.rotation.y = angle;
    stands.forEach((s, i) => {
      const on = i === chosen;
      s.heat = ease(s.heat, on ? 1 : 0, 6, dt);
      paint(s.model.accent, s.heat);
      s.lift.position.y = 0.22 + s.heat * 0.16;
      s.model.group.scale.setScalar(1 + s.heat * 0.3);
      s.turn = on ? s.turn + dt * 0.35 : ease(s.turn, 0, 4, dt);
      s.model.group.rotation.y = -0.45 * s.heat + Math.sin(s.turn) * 0.7 * s.heat;
      s.model.tick(t);
    });
    const far = Math.max(1, 1.02 / (size.w / size.h));
    camera.position.set(look.x * 0.5, 4.4 + look.y * 0.25, 1.6 + 12.4 * far);
    camera.lookAt(0, 1.05, 1.6);
    floor.points.visible = false;
  }, { robots: false });
  stage.scene.add(table);

  /** Turn the shorter way round to bring a stand to the front. */
  function face(index: number) {
    const want = -index * step, full = Math.PI * 2;
    goal = want + Math.round((angle - want) / full) * full;
  }
  const nearest = () => ((Math.round(-angle / step) % ids.length) + ids.length) % ids.length;

  const down = (e: PointerEvent) => { grabbed = { x: e.clientX, from: angle, moved: false }; host.setPointerCapture(e.pointerId); };
  const move = (e: PointerEvent) => {
    if (!grabbed) return;
    const by = e.clientX - grabbed.x;
    if (Math.abs(by) > 4) grabbed.moved = true;
    angle = goal = grabbed.from + (by / size()) * 2.6;
    const near = nearest();
    if (near !== chosen) { chosen = near; picked(near); }
    if (stage.still) stage.draw();
  };
  const size = () => Math.max(host.clientWidth, 320);
  const up = (e: PointerEvent) => {
    if (!grabbed) return;
    // A tap on the left or right side brings the neighbour round.
    if (!grabbed.moved && e.type === "pointerup") {
      const side = (e.clientX - host.getBoundingClientRect().left) / size();
      if (side < 0.3 || side > 0.7) { chosen = (chosen + (side < 0.3 ? -1 : 1) + ids.length) % ids.length; picked(chosen); }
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
    choose(index) { chosen = index; face(index); if (stage.still) stage.draw(); },
    dispose() {
      host.removeEventListener("pointerdown", down);
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerup", up);
      host.removeEventListener("pointercancel", up);
      for (const m of [top, plinth, ...stands.flatMap((s) => [s.base, s.model.accent])]) m.dispose();
      table.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); });
      marks.dispose();
      stage.dispose();
    },
  };
}
