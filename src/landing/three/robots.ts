import {
  CapsuleGeometry, CylinderGeometry, Group, Matrix4, Mesh, MeshStandardMaterial, DataTexture, LinearFilter,
  LinearMipmapLinearFilter, RepeatWrapping,
  type BufferGeometry, type Material, type Object3D,
} from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/*
 * The parts and materials every machine on the site is built from: carbon covers, aluminium frames, black
 * running gear, and one part (the "accent") that turns orange while the job is theirs. The robots themselves
 * are in fleet.ts, and the open machines in machines.ts. They stand on y = 0 and face +z.
 */

/** The five that act out the story on the landing page. */
export const HEROES = ["harbor", "atlas", "kite", "forge", "nimbus"] as const;
export type HeroId = (typeof HEROES)[number];
export type RobotId = HeroId | "sable" | "juno" | "reef";

export interface Robot {
  id: RobotId;
  group: Group;
  accent: MeshStandardMaterial;
  /** Height of the price tag above the floor. */
  top: number;
  /** One frame: seconds since start, and where the eyes should look (-1 to 1 each way). */
  tick(t: number, lookX: number, lookY: number): void;
}

export const black = new MeshStandardMaterial({ color: 0x101010, roughness: 0.42, metalness: 0.25 });
export const rubber = new MeshStandardMaterial({ color: 0x0a0a0a, roughness: 0.9 });
export const glass = new MeshStandardMaterial({ color: 0x050505, roughness: 0.08, metalness: 0.4 });
export const steel = new MeshStandardMaterial({ color: 0x9a9a9a, roughness: 0.3, metalness: 0.85 });
export const lamp = new MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: 1.6 });


/** A small repeating picture, drawn by a function that gives one brightness for each point. */
function pattern(w: number, h: number, repeat: number, at: (x: number, y: number) => number) {
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = at(x, y); data.set([v, v, v, 255], (y * w + x) * 4); }
  const map = new DataTexture(data, w, h);
  map.wrapS = map.wrapT = RepeatWrapping;
  map.repeat.setScalar(repeat);
  map.magFilter = LinearFilter;
  map.minFilter = LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}
const lines = Array.from({ length: 256 }, () => Math.random());
const brushed = pattern(8, 256, 1, (_, y) => 165 + lines[y] * 80);
/** Brushed aluminium. */
export const alloy = new MeshStandardMaterial({ color: 0xa9aeb4, roughness: 0.42, metalness: 0.9, roughnessMap: brushed, envMapIntensity: 1.25 });
/** Carbon-fibre-reinforced PEEK as it comes out of the mould: smooth, satin charcoal, with no weave to see. */
export const cover = new MeshStandardMaterial({ color: 0x36383b, roughness: 0.5, metalness: 0.2, envMapIntensity: 1.15 });
/** Motors and running gear. */
export const joint = new MeshStandardMaterial({ color: 0x141517, roughness: 0.55, metalness: 0.4 });
/** The part `paint` in stage.ts coats in orange. Bare, it is plain light grey, so that the load stands out. */
export function newAccent() {
  const accent = new MeshStandardMaterial({ color: 0x8d9296, roughness: 0.62 });
  accent.userData.bare = { color: accent.color.clone(), metalness: 0, envMapIntensity: 1 };
  return accent;
}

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
  add(g, rod(r * 0.56, width + 0.02), alloy);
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
