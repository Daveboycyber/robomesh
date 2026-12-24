import { CircleGeometry, Mesh, MeshBasicMaterial } from "three";
import { createStage, ease, ORANGE } from "./stage";

export interface Portrait { nod(): void; dispose(): void }

/** Kite-3 on its own, close up. It watches the pointer, and hops when it has something to say. */
export function createPortrait(host: HTMLElement): Portrait {
  let since = 9;
  const pool = new Mesh(new CircleGeometry(1.75, 96), new MeshBasicMaterial({ color: ORANGE, toneMapped: false }));
  pool.rotation.x = -Math.PI / 2;
  pool.position.y = -0.01;

  const stage = createStage(host, ({ camera, size, robots, look, floor }, _t, dt) => {
    since += dt;
    const kite = robots.find((r) => r.id === "kite")!;
    const hop = since < 0.55 ? Math.sin((since / 0.55) * Math.PI) : 0;
    kite.group.position.y = hop * 0.42;
    kite.group.rotation.y = ease(kite.group.rotation.y, -0.32 + look.x * 0.45, 5, dt);
    kite.group.rotation.z = hop * 0.06;
    stage.heat(kite, 1);
    const far = Math.max(1, 1.05 / (size.w / size.h));
    camera.position.set(0, 2.1 + look.y * 0.2, 8.4 * far);
    camera.lookAt(0, 1.45, 0);
    floor.uniforms.uRipple.value = Math.max(0, 1 - since / 1.6);
    floor.uniforms.uRadius.value = Math.min(since, 2) * 5;
  });
  for (const r of stage.robots) r.group.visible = r.id === "kite";
  stage.scene.add(pool);

  return {
    nod() { if (!stage.still) since = 0; },
    dispose() { pool.material.dispose(); stage.dispose(); },
  };
}
