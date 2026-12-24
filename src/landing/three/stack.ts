import {
  CylinderGeometry, Group, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry, type BufferGeometry, type Material,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { createStage, ease, paint } from "./stage";

export interface Stack {
  /** Bring a layer out. `close` opens the tower up and takes the camera to that layer. */
  choose(layer: number, close?: boolean): void;
  dispose(): void;
}

const GAP = 1.12, OPEN = 2.5, SIDE = 4.3;

/** The five layers under every job, with a robot standing on them. The chosen layer slides out in orange. */
export function createStack(host: HTMLElement): Stack {
  let chosen = 0, near = false, gap = GAP, zoom = 0, level = 3.75;
  const black = new MeshStandardMaterial({ color: 0x101010, roughness: 0.45, metalness: 0.2 });
  const pale = new MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.4 });

  const layers = Array.from({ length: 5 }, (_, i) => {
    const group = new Group(), skin = new MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.6 });
    const add = (geometry: BufferGeometry, material: Material, x: number, y: number, z: number) => {
      const mesh = new Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
      return mesh;
    };
    add(new RoundedBoxGeometry(SIDE, 0.34, SIDE, 5, 0.15), skin, 0, 0, 0);
    add(new RoundedBoxGeometry(SIDE - 0.5, 0.08, SIDE - 0.5, 3, 0.03), black, 0, -0.2, 0);
    // A small emblem on the front corner, where the layer above does not cover it.
    const y = 0.17, x = 1.35, z = 1.35;
    if (i === 0) {
      // Connect: sockets
      for (const [dx, dz] of [[-0.3, -0.3], [0.3, -0.3], [-0.3, 0.3], [0.3, 0.3]]) {
        add(new CylinderGeometry(0.17, 0.17, 0.16, 28), black, x + dx, y + 0.08, z + dz);
        add(new CylinderGeometry(0.07, 0.07, 0.3, 18), pale, x + dx, y + 0.15, z + dz);
      }
    } else if (i === 1) {
      // Identity: a key
      add(new TorusGeometry(0.26, 0.085, 14, 40), black, x - 0.25, y + 0.09, z + 0.1).rotation.x = Math.PI / 2;
      add(new RoundedBoxGeometry(0.75, 0.15, 0.15, 3, 0.05), black, x + 0.32, y + 0.09, z + 0.1);
      for (const dx of [0.42, 0.62]) add(new RoundedBoxGeometry(0.1, 0.15, 0.28, 3, 0.03), black, x + dx, y + 0.09, z + 0.24);
    } else if (i === 2) {
      // Bidding: prices coming down
      [0.62, 0.42, 0.22].forEach((h, n) => add(new RoundedBoxGeometry(0.26, h, 0.26, 3, 0.05), black, x - 0.38 + n * 0.38, y + h / 2, z + 0.1));
    } else if (i === 3) {
      // Escrow: a coin held in a ring
      add(new CylinderGeometry(0.3, 0.3, 0.12, 44), pale, x, y + 0.1, z);
      add(new TorusGeometry(0.46, 0.085, 14, 48), black, x, y + 0.09, z).rotation.x = Math.PI / 2;
    } else {
      // Teamwork: three joined agents
      const at: [number, number][] = [[-0.36, 0.28], [0.36, 0.28], [0, -0.34]];
      for (const [dx, dz] of at) add(new SphereGeometry(0.18, 26, 18), black, x + dx, y + 0.17, z + dz);
      at.forEach(([ax, az], n) => {
        const [bx, bz] = at[(n + 1) % 3];
        const bar = add(new RoundedBoxGeometry(Math.hypot(bx - ax, bz - az), 0.07, 0.07, 2, 0.02), black, x + (ax + bx) / 2, y + 0.17, z + (az + bz) / 2);
        bar.rotation.y = -Math.atan2(bz - az, bx - ax);
      });
    }
    return { group, skin, heat: 0 };
  });

  const stage = createStage(host, ({ camera, size, robots, look, floor }, t, dt) => {
    gap = ease(gap, near ? OPEN : GAP, 3.5, dt);
    zoom = ease(zoom, near ? 1 : 0, 3.5, dt);
    level = ease(level, near ? 0.6 + chosen * OPEN : 3.75, 3.5, dt);
    layers.forEach((layer, i) => {
      const on = i === chosen;
      layer.heat = ease(layer.heat, on ? 1 : 0, 6, dt);
      paint(layer.skin, layer.heat);
      layer.group.position.set(layer.heat * (0.75 - zoom * 0.45), 0.32 + i * gap + Math.sin(t * 1.1 + i * 0.7) * 0.035, layer.heat * 0.75);
    });
    const rider = robots.find((r) => r.id === "kite")!.group;
    rider.position.set(-0.15 + layers[4].heat * 0.75, 0.49 + 4 * gap + Math.sin(t * 1.1 + 2.8) * 0.035, -0.15 + layers[4].heat * 0.75);
    rider.rotation.y = 0.75 + look.x * 0.2;
    const far = Math.max(1, 0.95 / (size.w / size.h)) * (1 - zoom * 0.27);
    const turn = zoom * (0.12 * Math.sin(t * 0.3) + look.x * 0.12);
    camera.position.set(
      10.4 * far + look.x * 0.6 - turn * 9, level - 0.45 + (6.6 - zoom * 0.6) * far + look.y * 0.3, 12.3 * far + turn * 9);
    camera.lookAt(0.2, level, 0.2);
    floor.uniforms.uRipple.value = 0.6;
    floor.uniforms.uRadius.value = (t * 2.4) % 14;
  });
  for (const r of stage.robots) r.group.visible = r.id === "kite";
  stage.scene.add(...layers.map((l) => l.group));

  return {
    choose(layer, close = false) { chosen = layer; near = close; if (stage.still) stage.draw(); },
    dispose() {
      for (const m of [black, pale, ...layers.map((l) => l.skin)]) m.dispose();
      stage.dispose();
    },
  };
}
