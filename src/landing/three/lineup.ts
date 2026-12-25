import type { RobotId } from "./robots";
import { createStage, ease } from "./stage";

export interface Lineup { choose(id: RobotId): void; dispose(): void }

/** Where the machines that were not asked wait, left to right. */
const BACK: [number, number][] = [[-3.4, -7.5], [-1.5, -9.5], [3.9, -7.5], [7, -6], [1.7, -13.5], [7.6, -11.5], [11.5, -9]];

/** How large each is drawn when it is chosen, so that a truck and a drone both fill the stage. */
const FRONT: Record<RobotId, number> = {
  harbor: 0.74, atlas: 1.02, kite: 1.2, forge: 1, nimbus: 1.05, sable: 1.4, juno: 1.2, reef: 1.25,
};

/** The chosen robot stands in front and turns; drag to turn it yourself. */
export function createLineup(host: HTMLElement, first: RobotId): Lineup {
  let chosen = first, spin = -0.5, push = 0, dragX: number | null = null;
  const heat = new Map<string, number>();

  const stage = createStage(host, ({ camera, size, robots, look }, _t, dt) => {
    if (dragX === null) spin += push * dt;
    push = ease(push, 0.25, 1.6, dt);
    let slot = 0;
    for (const r of robots) {
      const on = r.id === chosen;
      const [x, z] = on ? [0, 0] : BACK[slot++];
      const g = r.group, speed = stage.still ? 99 : 4.5;
      const size3 = on ? FRONT[r.id] : 0.8;
      g.position.x = ease(g.position.x, x, speed, dt);
      g.position.z = ease(g.position.z, z, speed, dt);
      g.scale.setScalar(ease(g.scale.x, size3, speed, dt));
      g.rotation.y = on ? spin : ease(g.rotation.y, -x * 0.07, speed, dt);
      heat.set(r.id, ease(heat.get(r.id) ?? 0, on ? 1 : 0, 5, dt));
      stage.heat(r, heat.get(r.id)!);
    }
    const tall = size.w / size.h < 1;
    camera.position.set(look.x * 0.4, 2.7, tall ? 14 : 11.5);
    camera.lookAt(0, 1.45, 0);
    camera.setViewOffset(size.w, size.h, tall ? 0 : -0.06 * size.w, 0, size.w, size.h);
  });

  const down = (e: PointerEvent) => { dragX = e.clientX; host.setPointerCapture(e.pointerId); };
  const move = (e: PointerEvent) => {
    if (dragX === null) return;
    const by = (e.clientX - dragX) * 0.011;
    dragX = e.clientX;
    spin += by;
    push = Math.max(-5, Math.min(5, by * 45));
    if (stage.still) stage.draw();
  };
  const up = () => { dragX = null; };
  host.addEventListener("pointerdown", down);
  host.addEventListener("pointermove", move);
  host.addEventListener("pointerup", up);
  host.addEventListener("pointercancel", up);

  return {
    choose(id) { chosen = id; spin = -0.5; if (stage.still) stage.draw(); },
    dispose() {
      host.removeEventListener("pointerdown", down);
      host.removeEventListener("pointermove", move);
      host.removeEventListener("pointerup", up);
      host.removeEventListener("pointercancel", up);
      stage.dispose();
    },
  };
}
