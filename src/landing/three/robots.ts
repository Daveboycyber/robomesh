import {
  CapsuleGeometry, CylinderGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry,
  type BufferGeometry, type Material, type Object3D,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/*
 * The five robots, built from simple solids: white shells, black running gear, and one part (the
 * "accent") that turns orange while the job is theirs. They stand on y = 0 and face +z.
 */

export type RobotId = "harbor" | "atlas" | "kite" | "forge" | "nimbus";

export interface Robot {
  id: RobotId;
  group: Group;
  accent: MeshStandardMaterial;
  /** Height of the price tag above the floor. */
  top: number;
  /** One frame: seconds since start, and where the eyes should look (-1 to 1 each way). */
  tick(t: number, lookX: number, lookY: number): void;
}

export const white = new MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.34, metalness: 0.02 });
export const black = new MeshStandardMaterial({ color: 0x101010, roughness: 0.42, metalness: 0.25 });
export const rubber = new MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.9 });
export const glass = new MeshStandardMaterial({ color: 0x050505, roughness: 0.08, metalness: 0.4 });
export const steel = new MeshStandardMaterial({ color: 0x9a9a9a, roughness: 0.3, metalness: 0.85 });
export const lamp = new MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1.6 });

export const newAccent = () => new MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.62 });

export function add(parent: Object3D, geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0) {
  const mesh = new Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}
export const box = (w: number, h: number, d: number, r = 0.05) =>
  new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
export const rod = (r: number, h: number, seg = 36) => new CylinderGeometry(r, r, h, seg);

/** Mark a mesh that is moved by itself, so that `compact` leaves it alone. */
export function loose<T extends Object3D>(part: T): T {
  part.userData.loose = true;
  return part;
}

/**
 * Join the parts of a model that never move against each other, one mesh for each material. A robot
 * goes from about thirty things to draw to a handful, which is what phones are slow at.
 */
export function compact<T extends Object3D>(root: T): T {
  // A group that only positions its parts, such as a wheel, is folded into its parent first.
  for (const child of [...root.children]) {
    compact(child);
    if (!child.userData.fixed) continue;
    child.updateMatrix();
    for (const part of [...child.children]) { part.applyMatrix4(child.matrix); root.add(part); }
    root.remove(child);
  }
  const same = new Map<string, Mesh<BufferGeometry, Material>[]>();
  for (const part of root.children) {
    if (!(part instanceof Mesh) || part.children.length || part.userData.loose || Array.isArray(part.material)) continue;
    const key = `${part.material.uuid}${part.castShadow}`;
    same.set(key, [...(same.get(key) ?? []), part]);
  }
  for (const parts of same.values()) {
    if (parts.length < 2) continue;
    const shapes = parts.map((p) => {
      p.updateMatrix();
      const shape = p.geometry.index ? p.geometry.toNonIndexed() : p.geometry.clone();
      return shape.applyMatrix4(p.matrix as Matrix4);
    });
    const whole = mergeGeometries(shapes);
    if (!whole) continue;
    const [first, ...rest] = parts;
    for (const p of parts) p.geometry.dispose();
    for (const s of shapes) s.dispose();
    first.geometry = whole;
    first.position.set(0, 0, 0);
    first.rotation.set(0, 0, 0);
    first.scale.set(1, 1, 1);
    root.remove(...rest);
  }
  return root;
}

export function wheel(parent: Object3D, x: number, z: number, r: number, width: number) {
  const g = new Group();
  g.position.set(x, r, z);
  g.rotation.z = Math.PI / 2;
  add(g, rod(r, width), rubber);
  add(g, rod(r * 0.56, width + 0.02), white);
  add(g, rod(r * 0.2, width + 0.05), black);
  g.userData.fixed = true;
  parent.add(g);
}

/** A dark visor with two lit eyes that follow a point. */
export function face(parent: Object3D, w: number, h: number, x: number, y: number, z: number) {
  const g = new Group();
  g.position.set(x, y, z);
  add(g, box(w, h, 0.12, h * 0.42), glass);
  const eyes = new Group();
  eyes.position.z = 0.062;
  const shape = new CapsuleGeometry(h * 0.1, h * 0.2, 6, 14);
  for (const side of [-1, 1]) add(eyes, shape, lamp, side * w * 0.17, 0, 0).castShadow = false;
  g.add(eyes);
  parent.add(g);
  let nextBlink = 1.5 + Math.random() * 4;
  return (t: number, lookX: number, lookY: number) => {
    eyes.position.x = lookX * w * 0.17;
    eyes.position.y = lookY * h * 0.14;
    if (t > nextBlink + 0.14) nextBlink = t + 2 + Math.random() * 4;
    eyes.scale.y = t > nextBlink ? 0.12 : 1;
  };
}

function kite(): Robot {
  const group = new Group(), accent = newAccent();
  add(group, box(1.02, 0.24, 1.42, 0.08), black, 0, 0.42);
  add(group, box(1.2, 0.58, 1.56, 0.2), white, 0, 0.77);
  add(group, box(1.08, 0.16, 1.4, 0.08), accent, 0, 1.1);
  add(group, box(0.34, 0.03, 0.08, 0.015), black, 0, 1.185, 0.5);
  for (const x of [-0.64, 0.64]) for (const z of [-0.54, 0, 0.54]) wheel(group, x, z, 0.25, 0.2);
  add(group, box(1.08, 0.07, 0.1, 0.03), black, 0, 0.5, 0.78);
  const mast = new Group();
  mast.position.set(-0.42, 1.1, -0.56);
  add(mast, rod(0.016, 1, 10), black, 0, 0.5);
  add(mast, new SphereGeometry(0.06, 20, 14), accent, 0, 1.02);
  group.add(mast);
  const look = face(group, 0.88, 0.32, 0, 0.8, 0.76);
  return {
    id: "kite", group, accent, top: 2.35,
    tick(t, x, y) { look(t, x, y); mast.rotation.z = Math.sin(t * 1.7) * 0.05; },
  };
}

function atlas(): Robot {
  const group = new Group(), accent = newAccent();
  add(group, box(1.36, 0.34, 1.9, 0.1), black, 0, 0.42, -0.2);
  add(group, box(1.3, 1.0, 0.85, 0.2), white, 0, 1.05, -0.65);
  add(group, box(0.9, 0.05, 0.02, 0.01), black, 0, 0.95, -0.22);
  for (const x of [-0.72, 0.72]) for (const z of [-0.82, 0.42]) wheel(group, x, z, 0.28, 0.2);
  for (const x of [-0.42, 0.42]) add(group, box(0.1, 2.1, 0.14, 0.03), black, x, 1.45, -0.08);
  add(group, box(0.94, 0.1, 0.12, 0.03), black, 0, 2.48, -0.08);
  const lift = new Group();
  add(lift, box(0.98, 0.34, 0.08, 0.03), steel, 0, 0.16, 0.04);
  for (const x of [-0.3, 0.3]) add(lift, box(0.16, 0.05, 1.2, 0.02), steel, x, 0, 0.62);
  add(lift, box(1.0, 0.72, 0.94, 0.04), accent, 0, 0.4, 0.68);
  for (const y of [0.2, 0.6]) add(lift, box(1.02, 0.035, 0.96, 0.01), black, 0, y, 0.68);
  group.add(lift);
  const head = new Group();
  head.position.set(0, 1.74, -0.65);
  add(head, rod(0.16, 0.2), black, 0, -0.12);
  add(head, box(0.82, 0.42, 0.5, 0.18), white, 0, 0.12);
  const look = face(head, 0.66, 0.26, 0, 0.12, 0.23);
  group.add(head);
  return {
    id: "atlas", group, accent, top: 2.75,
    tick(t, x, y) { look(t, x, y); head.rotation.y = x * 0.5; lift.position.y = 0.72 + Math.sin(t * 0.7) * 0.12; },
  };
}

function nimbus(): Robot {
  const group = new Group(), accent = newAccent(), body = new Group();
  add(body, new SphereGeometry(0.46, 40, 28), white).scale.set(1, 0.52, 1.25);
  add(body, new SphereGeometry(0.3, 32, 20), accent, 0, 0.14, -0.06).scale.set(1, 0.5, 1.3);
  const rotors: Group[] = [];
  for (const x of [-0.95, 0.95]) for (const z of [-0.9, 0.9]) {
    const arm = add(body, rod(0.045, 1.05, 14), black, x * 0.52, 0.03, z * 0.52);
    arm.rotation.set(Math.PI / 2, 0, -Math.atan2(x, z), "YXZ");
    arm.rotation.y = Math.atan2(x, z);
    arm.rotation.z = 0;
    add(body, new TorusGeometry(0.52, 0.045, 14, 56), black, x, 0.08, z).rotation.x = Math.PI / 2;
    add(body, rod(0.085, 0.2, 20), black, x, 0.06, z);
    const spin = new Group();
    spin.position.set(x, 0.17, z);
    add(spin, box(0.94, 0.014, 0.08, 0.006), steel);
    add(spin, rod(0.05, 0.05, 16), white);
    rotors.push(spin);
    body.add(spin);
  }
  for (const x of [-0.24, 0.24]) {
    add(body, rod(0.02, 0.36, 8), black, x, -0.3);
    add(body, box(0.05, 0.04, 0.8, 0.018), black, x, -0.48);
  }
  const look = face(body, 0.56, 0.22, 0, -0.02, 0.55);
  group.add(body);
  return {
    id: "nimbus", group, accent, top: 3.5,
    tick(t, x, y) {
      look(t, x, y);
      body.position.y = 2.75 + Math.sin(t * 1.3) * 0.09;
      body.rotation.set(Math.sin(t * 0.9) * 0.05, x * 0.25, Math.cos(t * 1.1) * 0.05);
      rotors.forEach((r, i) => { r.rotation.y = t * (i % 2 ? 26 : -26); });
    },
  };
}

function forge(): Robot {
  const group = new Group(), accent = newAccent();
  add(group, box(1.5, 0.14, 1.5, 0.06), black, 0, 0.07);
  add(group, rod(0.52, 0.22), white, 0, 0.24);
  const turret = new Group();
  turret.position.y = 0.35;
  add(turret, rod(0.4, 0.36), black, 0, 0.18);
  const joint = (parent: Object3D, r: number, w: number) => {
    add(parent, rod(r, w), black).rotation.z = Math.PI / 2;
    add(parent, rod(r * 0.55, w + 0.03), white).rotation.z = Math.PI / 2;
  };
  const shoulder = new Group();
  shoulder.position.y = 0.56;
  joint(shoulder, 0.27, 0.56);
  add(shoulder, box(0.36, 1.3, 0.38, 0.14), white, 0, 0.72);
  const elbow = new Group();
  elbow.position.y = 1.4;
  joint(elbow, 0.22, 0.48);
  add(elbow, box(0.28, 1.05, 0.3, 0.12), accent, 0, 0.6);
  const wrist = new Group();
  wrist.position.y = 1.16;
  joint(wrist, 0.16, 0.36);
  const look = face(wrist, 0.46, 0.2, 0, 0.18, 0.17);
  add(wrist, box(0.42, 0.26, 0.26, 0.08), white, 0, 0.18);
  const fingers = [-1, 1].map((side) => loose(add(wrist, box(0.07, 0.36, 0.14, 0.025), black, side * 0.13, 0.46)));
  elbow.add(wrist);
  shoulder.add(elbow);
  turret.add(shoulder);
  group.add(turret);
  return {
    id: "forge", group, accent, top: 3.0,
    tick(t, x, y) {
      look(t, x, y);
      turret.rotation.y = Math.sin(t * 0.45) * 0.35 + x * 0.2;
      shoulder.rotation.x = -0.35 + Math.sin(t * 0.6) * 0.1;
      elbow.rotation.x = 1.35 + Math.sin(t * 0.6 + 1) * 0.16;
      wrist.rotation.x = 0.5 + Math.sin(t * 0.8) * 0.15;
      const grip = 0.13 + Math.sin(t * 1.2) * 0.04;
      fingers[0].position.x = -grip;
      fingers[1].position.x = grip;
    },
  };
}

function harbor(): Robot {
  const group = new Group(), accent = newAccent();
  for (const x of [-1.6, 1.6]) {
    for (const z of [-0.85, 0.85]) {
      add(group, box(0.24, 3.1, 0.24, 0.05), white, x, 1.85, z);
      add(group, box(0.34, 0.3, 0.6, 0.08), black, x, 0.36, z);
      for (const dz of [-0.17, 0.17]) wheel(group, x, z + dz, 0.15, 0.22);
    }
    add(group, box(0.16, 0.16, 1.7, 0.04), black, x, 1.1, 0);
    add(group, box(0.28, 0.26, 2.1, 0.05), white, x, 3.42, 0);
  }
  for (const z of [-0.85, 0.85]) add(group, box(4.3, 0.3, 0.26, 0.05), white, 0, 3.66, z);
  const trolley = new Group();
  add(trolley, box(0.95, 0.26, 2.0, 0.07), black, 0, 3.92);
  add(trolley, rod(0.15, 0.7), steel, 0, 4.1).rotation.x = Math.PI / 2;
  const load = new Group();
  add(load, box(1.5, 0.12, 0.8, 0.04), black, 0, 0.5);
  add(load, box(1.7, 0.8, 0.86, 0.03), accent);
  for (let i = -4; i <= 4; i++) {
    for (const z of [-0.435, 0.435]) add(load, box(0.05, 0.66, 0.03, 0.01), accent, i * 0.18, 0, z);
  }
  load.position.y = 1.55;
  for (const x of [-0.4, 0.4]) for (const z of [-0.28, 0.28]) add(trolley, rod(0.014, 1.85, 6), black, x, 2.98, z);
  trolley.add(load);
  group.add(trolley);
  const cab = new Group();
  cab.position.set(-1.05, 3.2, 0.98);
  add(cab, box(0.72, 0.58, 0.55, 0.14), white);
  const look = face(cab, 0.6, 0.32, 0, 0, 0.25);
  group.add(cab);
  return {
    id: "harbor", group, accent, top: 4.75,
    tick(t, x, y) { look(t, x, y); trolley.position.x = 0.25 + Math.sin(t * 0.35) * 0.35; cab.rotation.y = x * 0.35; },
  };
}

/** One at a time, for the map in the app. */
const ready = (make: () => Robot) => () => { const robot = make(); compact(robot.group); return robot; };
export const BUILD: Record<RobotId, () => Robot> = {
  harbor: ready(harbor), atlas: ready(atlas), kite: ready(kite), forge: ready(forge), nimbus: ready(nimbus),
};
export const createRobots = (): Robot[] => Object.values(BUILD).map((make) => make());
