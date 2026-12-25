import {
  type BufferGeometry, CapsuleGeometry, CatmullRomCurve3, CircleGeometry, Color, ExtrudeGeometry, Group,
  type Material, MeshBasicMaterial, type Object3D,
  BufferGeometry as Geometry, Float32BufferAttribute, Points, PointsMaterial, Shape, SphereGeometry,
  TorusGeometry, TubeGeometry, Vector3, BoxGeometry, DoubleSide,
} from "three";
import {
  add, alloy, box, compact, cover, glass, HEROES, joint, lamp, loose, newAccent, rod, rubber, steel, type Robot, type RobotId,
} from "./robots";

/*
 * Our robots, as the kinds of machine that are sold today: a humanoid, a robot dog, a camera drone, a
 * six-axis arm, a driverless truck, a floor cleaner, a field robot and an underwater inspector. The designs are our own and
 * follow no single product. Frames are bare aluminium; covers are carbon-fibre-reinforced PEEK.
 * The "accent" turns orange while the job is theirs, and they stand on y = 0 facing +z.
 */

/** What the story asks of a robot. All zero is standing at ease. */
export interface Moves {
  /** How much of the show it puts on, 0 to 1. */
  power: number;
  /** Lean into a turn, and nose up or down, in radians. */
  bank: number; pitch: number;
  /** How many strides it has taken. */
  stride: number;
  /** How far it is through a backflip, 0 to 1. */
  flip: number;
}
export type Machine = Robot & { moves: Moves };
const atEase = (): Moves => ({ power: 0, bank: 0, pitch: 0, stride: 0, flip: 0 });

export type P = [x: number, y: number, z: number];

export const lit = new MeshBasicMaterial({ color: new Color(0xff5a1f), toneMapped: false });
export const blur = new MeshBasicMaterial({ color: 0x2a2a2a, transparent: true, opacity: 0.13, depthWrite: false, side: DoubleSide });
export const block = (w: number, h: number, d: number) => new BoxGeometry(w, h, d);
export const pill = (r: number, length: number) => new CapsuleGeometry(r, Math.max(length - r * 2, 0.001), 6, 20);

/** A side outline, [z, y], stretched across the width of the robot, with soft edges. */
export function hull(outline: [number, number][], width: number, bevel = 0.06) {
  const shape = new Shape();
  outline.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  const inner = Math.max(width - bevel * 2, 0.001);
  return new ExtrudeGeometry(shape, { depth: inner, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 4 })
    .translate(0, 0, -inner / 2).rotateY(-Math.PI / 2);
}

const UP = new Vector3(0, 1, 0), DOWN = new Vector3(0, -1, 0);
/** A part that runs from one point to another. */
function between(parent: Object3D, geometry: (length: number) => BufferGeometry, material: Material, from: P, to: P) {
  const a = new Vector3(...from), way = new Vector3(...to).sub(a);
  const part = add(parent, geometry(way.length()), material, ...a.clone().addScaledVector(way, 0.5).toArray());
  part.quaternion.setFromUnitVectors(UP, way.normalize());
  return part;
}
export const bar = (parent: Object3D, material: Material, from: P, to: P, r: number) => between(parent, (l) => rod(r, l, 16), material, from, to);
/** A loose cable that hangs through a few points. */
export function cable(parent: Object3D, points: P[], r = 0.022) {
  add(parent, new TubeGeometry(new CatmullRomCurve3(points.map((p) => new Vector3(...p))), 24, r, 8), rubber);
}
/** A motor lying across the robot: a black drum with an aluminium cap and bolts. */
export function motor(parent: Object3D, r: number, w: number, x: number, y: number, z: number) {
  add(parent, rod(r, w, 32), joint, x, y, z).rotation.z = Math.PI / 2;
  add(parent, rod(r * 0.74, w + 0.035, 32), alloy, x, y, z).rotation.z = Math.PI / 2;
  add(parent, rod(r * 0.4, w + 0.05, 24), joint, x, y, z).rotation.z = Math.PI / 2;
}

/** A limb of two bones, both drawn hanging straight down from their joint. */
interface Limb { upper: Group; lower: Group; a: number; b: number; bend: Vector3 }
const line = new Vector3(), side = new Vector3(), knee = new Vector3();
/** Put the end of a limb at a point. The joint in the middle goes where it must. */
function reach({ upper, lower, a, b, bend }: Limb, from: Vector3, to: Vector3) {
  line.copy(to).sub(from);
  const far = Math.min(Math.max(line.length(), Math.abs(a - b) + 0.01), a + b - 0.001);
  line.normalize();
  const along = (a * a - b * b + far * far) / (2 * far);
  side.copy(bend).addScaledVector(line, -bend.dot(line)).normalize();
  knee.copy(from).addScaledVector(line, along).addScaledVector(side, Math.sqrt(Math.max(a * a - along * along, 0)));
  const end = side.copy(from).addScaledVector(line, far);
  upper.position.copy(from);
  upper.quaternion.setFromUnitVectors(DOWN, line.copy(knee).sub(from).normalize());
  lower.position.copy(knee);
  lower.quaternion.setFromUnitVectors(DOWN, line.copy(end).sub(knee).normalize());
}

/** A smooth step from 0 to 1 between two moments. */
const rise = (at: number, from: number, to: number) => {
  const k = Math.min(Math.max((at - from) / (to - from), 0), 1);
  return k * k * (3 - 2 * k);
};

/** The courier: a robot dog with a parcel on its back. It trots, runs and does a backflip. */
function kite(): Machine {
  const moves = atEase(), group = new Group(), accent = newAccent(), body = new Group();
  const HEIGHT = 1.28;
  // Body: an aluminium tray between two covers, and rounded ends.
  add(body, hull([[-1.0, -0.1], [-0.86, -0.2], [0.86, -0.2], [1.02, -0.08], [1.02, 0.08], [0.84, 0.22], [-0.84, 0.22], [-1.0, 0.12]], 0.56, 0.08), cover);
  add(body, box(0.6, 0.07, 1.5, 0.03), alloy, 0, 0.0);
  add(body, box(0.44, 0.05, 1.42, 0.02), joint, 0, 0.235);
  for (const x of [-0.17, 0.17]) add(body, box(0.045, 0.05, 1.42, 0.015), alloy, x, 0.27);
  for (let i = 0; i < 6; i++) add(body, block(0.58, 0.016, 0.03), joint, 0, -0.1, -0.3 + i * 0.12);
  // The parcel, strapped to the rails.
  add(body, box(0.6, 0.42, 0.84, 0.05), accent, 0, 0.51, -0.18);
  for (const z of [-0.42, 0.06]) add(body, box(0.62, 0.44, 0.06, 0.02), joint, 0, 0.51, z);
  // Sensors: a glass nose with a light bar, side cameras and a lidar puck.
  const nose = new Group();
  nose.position.set(0, 0.02, 0.98);
  add(nose, box(0.5, 0.3, 0.2, 0.09), alloy);
  add(nose, box(0.43, 0.23, 0.08, 0.035), glass, 0, 0, 0.08);
  const eyes = loose(new Group());
  for (const x of [-0.12, 0.12]) {
    add(eyes, rod(0.042, 0.02, 24), steel, x, -0.01, 0.122).rotation.x = Math.PI / 2;
    add(eyes, rod(0.026, 0.026, 20), glass, x, -0.01, 0.123).rotation.x = Math.PI / 2;
  }
  add(eyes, box(0.3, 0.022, 0.014, 0.007), lit, 0, 0.075, 0.122).castShadow = false;
  nose.add(eyes);
  body.add(nose);
  add(body, rod(0.11, 0.05, 28), alloy, 0, 0.3, 0.55);
  add(body, rod(0.1, 0.11, 28), glass, 0, 0.375, 0.55);
  add(body, rod(0.11, 0.025, 28), alloy, 0, 0.44, 0.55);

  const legs = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => {
    const hip = new Vector3(sx * 0.43, -0.03, sz * 0.72);
    add(body, rod(0.17, 0.26, 32), joint, sx * 0.3, hip.y, hip.z).rotation.x = Math.PI / 2;
    motor(body, 0.18, 0.18, hip.x, hip.y, hip.z);
    const upper = new Group(), lower = new Group();
    add(upper, hull([[-0.15, 0.04], [0.13, 0.04], [0.075, -0.68], [-0.075, -0.68]], 0.13, 0.05), cover);
    add(upper, box(0.145, 0.42, 0.05, 0.02), alloy, 0, -0.34, -0.01);
    motor(lower, 0.095, 0.15, 0, 0, 0);
    add(lower, pill(0.042, 0.72), alloy, 0, -0.35, 0);
    add(lower, box(0.075, 0.26, 0.09, 0.03), cover, 0, -0.2, 0.012);
    add(lower, new SphereGeometry(0.075, 20, 14), rubber, 0, -0.69, 0);
    body.add(upper, lower);
    return { hip, upper, lower, a: 0.7, b: 0.68, bend: new Vector3(0, 0, -1), sx, sz, late: sx * sz > 0 ? 0 : 0.5 };
  }));
  group.add(body);
  const foot = new Vector3();
  return {
    id: "kite", group, accent, moves, top: 2.35,
    tick(t, x, y) {
      const { power, bank, pitch, stride, flip } = moves;
      nose.rotation.set(-y * 0.2, x * 0.35, 0);
      // A flip: crouch, jump, turn over with the legs tucked, land and stand up.
      const air = Math.min(Math.max((flip - 0.2) / 0.55, 0), 1), aloft = 4 * air * (1 - air);
      const crouch = rise(flip, 0, 0.16) - rise(flip, 0.17, 0.24) + 0.8 * (rise(flip, 0.72, 0.78) - rise(flip, 0.8, 1));
      const dip = -0.42 * crouch + Math.abs(Math.sin(stride * Math.PI * 2)) * 0.07 * power + Math.sin(t * 1.7) * 0.012 - 0.06 * power;
      body.position.y = HEIGHT + dip + aloft * 1.55;
      const turn = air * air * (3 - 2 * air);
      body.rotation.set(pitch - turn * Math.PI * 2 - 0.22 * (rise(flip, 0.1, 0.2) - rise(flip, 0.2, 0.3)), 0, bank);
      for (const leg of legs) {
        const at = (((stride + leg.late) % 1) + 1) % 1, swing = at > 0.5 ? (at - 0.5) * 2 : 0;
        const step = at < 0.5 ? 0.5 - at * 2 : -0.5 + swing * swing * (3 - 2 * swing);
        // Leaning lowers one side, so the feet there have less far to go.
        const ground = 0.075 - HEIGHT - dip - Math.sin(bank) * leg.hip.x + Math.sin(pitch) * leg.hip.z;
        foot.set(leg.hip.x + leg.sx * 0.05 - Math.sin(bank) * 0.9 * (1 - aloft), ground + Math.sin(swing * Math.PI) * 0.34 * power, leg.hip.z - 0.02 + step * 0.86 * power);
        foot.lerp(side.set(leg.hip.x, -0.5, leg.hip.z + leg.sz * 0.12), aloft > 0 ? Math.min(aloft * 1.6, 1) : 0);
        reach(leg, leg.hip, foot);
      }
    },
  };
}

/** The loader: a humanoid that walks with a crate, lifts it overhead and turns right round at the waist. */
function atlas(): Machine {
  const moves = atEase(), group = new Group(), accent = newAccent();
  const hips = new Group(), torso = new Group(), head = new Group(), crate = new Group();
  const HEIGHT = 1.62;
  add(hips, box(0.5, 0.26, 0.34, 0.11), cover);
  add(hips, box(0.3, 0.18, 0.38, 0.06), joint, 0, -0.06);
  add(hips, rod(0.19, 0.12, 36), alloy, 0, 0.18);
  torso.position.y = 0.25;
  add(torso, rod(0.17, 0.12, 36), joint, 0, 0.02);
  add(torso, hull([[-0.2, 0.06], [0.16, 0.06], [0.26, 0.4], [0.24, 0.86], [0.1, 0.98], [-0.18, 0.98], [-0.3, 0.78], [-0.29, 0.36]], 0.72, 0.1), cover);
  add(torso, hull([[0.1, 0.3], [0.23, 0.42], [0.225, 0.8], [0.1, 0.9]], 0.46, 0.04), alloy, 0, 0, 0.055);
  add(torso, rod(0.055, 0.03, 28), joint, 0, 0.62, 0.3).rotation.x = Math.PI / 2;
  add(torso, new TorusGeometry(0.05, 0.011, 10, 32), lit, 0, 0.62, 0.318).castShadow = false;
  // Battery and cooling at the back.
  add(torso, box(0.48, 0.56, 0.16, 0.05), joint, 0, 0.56, -0.32);
  for (let i = 0; i < 6; i++) add(torso, block(0.38, 0.02, 0.02), alloy, 0, 0.38 + i * 0.07, -0.405);
  for (const s of [-1, 1]) motor(torso, 0.17, 0.2, s * 0.45, 0.82, 0);

  head.position.set(0, 1.12, 0.02);
  add(head, rod(0.085, 0.18, 24), joint, 0, -0.09);
  add(head, box(0.36, 0.42, 0.36, 0.15), cover, 0, 0.16);
  add(head, box(0.31, 0.34, 0.12, 0.055), glass, 0, 0.16, 0.145);
  for (const s of [-1, 1]) add(head, rod(0.085, 0.05, 28), alloy, s * 0.185, 0.17).rotation.z = Math.PI / 2;
  const eyes = loose(new Group());
  for (const s of [-1, 1]) add(eyes, pill(0.017, 0.085), lit, s * 0.062, 0.19, 0.208).castShadow = false;
  head.add(eyes);
  torso.add(head);

  add(crate, box(0.98, 0.66, 0.72, 0.035), accent);
  for (const y of [-0.31, 0.31]) add(crate, box(1.0, 0.05, 0.74, 0.015), joint, 0, y);
  for (const x of [-0.3, 0.3]) add(crate, block(0.05, 0.62, 0.735), joint, x, 0);
  torso.add(crate);
  const arms = [-1, 1].map((s) => {
    const upper = new Group(), lower = new Group();
    add(upper, box(0.2, 0.26, 0.22, 0.09), cover, s * 0.02, -0.02);
    add(upper, pill(0.085, 0.56), cover, 0, -0.27);
    add(upper, rod(0.092, 0.05, 28), alloy, 0, -0.2);
    motor(lower, 0.1, 0.17, 0, 0, 0);
    add(lower, pill(0.07, 0.5), alloy, 0, -0.24);
    add(lower, box(0.15, 0.24, 0.16, 0.055), cover, 0, -0.24);
    // A hand: a palm, three fingers and a thumb.
    add(lower, rod(0.055, 0.07, 20), joint, 0, -0.48);
    add(lower, box(0.06, 0.15, 0.16, 0.025), joint, 0, -0.58);
    for (const z of [-0.055, 0, 0.055]) add(lower, pill(0.02, 0.17), alloy, 0, -0.7, z);
    add(lower, pill(0.02, 0.12), alloy, -s * 0.05, -0.58, 0.09).rotation.x = -0.6;
    torso.add(upper, lower);
    return { s, from: new Vector3(s * 0.58, 0.82, 0), upper, lower, a: 0.54, b: 0.62, bend: new Vector3(s * 0.75, -0.7, -0.45).normalize() };
  });
  const legs = [-1, 1].map((s) => {
    const upper = new Group(), lower = new Group(), sole = new Group();
    motor(upper, 0.15, 0.2, 0, 0, 0);
    add(upper, hull([[-0.13, 0.02], [0.14, 0.02], [0.1, -0.7], [-0.09, -0.7]], 0.2, 0.07), cover);
    add(upper, box(0.215, 0.36, 0.06, 0.02), alloy, 0, -0.38, 0.01);
    motor(lower, 0.12, 0.21, 0, 0, 0);
    add(lower, hull([[-0.12, -0.04], [0.09, -0.04], [0.05, -0.7], [-0.045, -0.7]], 0.15, 0.05), alloy);
    add(lower, hull([[0.0, -0.1], [0.1, -0.12], [0.07, -0.52], [0.0, -0.56]], 0.17, 0.03), cover);
    motor(sole, 0.07, 0.17, 0, 0, 0);
    add(sole, box(0.2, 0.09, 0.46, 0.04), cover, 0, -0.065, 0.06);
    add(sole, box(0.21, 0.04, 0.47, 0.015), rubber, 0, -0.11, 0.06);
    group.add(upper, lower, sole);
    return { s, hip: new Vector3(s * 0.23, -0.06, 0), foot: new Vector3(s * 0.25, 0.13, 0), upper, lower, sole, a: 0.74, b: 0.74, bend: new Vector3(s * 0.12, 0, 1), late: s > 0 ? 0 : 0.5 };
  });
  hips.add(torso);
  group.add(hips);

  const STEP = 1.15, SWING = 0.42;
  const walk = (t: number, into: Vector3) => into.set(0, 0, Math.sin(t * 0.75) * 0.6 * moves.power);
  const was = new Vector3(), next = new Vector3(), from = new Vector3(), to = new Vector3();
  return {
    id: "atlas", group, accent, moves, top: 3.25,
    tick(t, x, y) {
      const { power } = moves, beat = (t * 0.115) % 1;
      const up = (rise(beat, 0.12, 0.26) - rise(beat, 0.66, 0.8)) * power;
      const round = rise(beat, 0.34, 0.58) * Math.PI * 2 * (power > 0.5 ? 1 : 0);
      walk(t, hips.position);
      const tread = (t / STEP) * Math.PI * 2;
      hips.position.y = HEIGHT - 0.06 - 0.05 * power + Math.cos(tread * 2) * 0.025 * power;
      hips.position.x = Math.sin(tread) * 0.05 * power;
      hips.rotation.set(0, Math.sin(tread) * 0.07 * power, -Math.sin(tread) * 0.03 * power);
      torso.rotation.set(0.05 * (1 - up), round + Math.sin(t * 0.6) * 0.06, 0);
      head.rotation.set(-y * 0.25 - up * 0.1, x * 0.6 - (up > 0.5 ? 0 : Math.sin(t * 0.8) * 0.15 * power), 0);
      crate.position.set(0, 0.22 + up * 1.62 + Math.sin(t * 1.6) * 0.01, 0.72 - Math.sin(Math.min(up, 1) * Math.PI) * -0.1 - up * 0.66);
      for (const arm of arms) reach(arm, arm.from, to.set(arm.s * 0.54, crate.position.y - 0.04 - up * 0.1, crate.position.z - 0.05));
      for (const leg of legs) {
        const phase = t / STEP + leg.late, n = Math.floor(phase), part = Math.min((phase - n) / SWING, 1);
        // A foot stands where the body will be halfway through its stand, so it never slides.
        const stand = (k: number, into: Vector3) => walk((k - leg.late + 0.5 + SWING / 2) * STEP, into).add(leg.foot);
        to.copy(stand(n - 1, was)).lerp(stand(n, next), part * part * (3 - 2 * part));
        const lifted = Math.sin(Math.PI * part) * power;
        to.y += lifted * 0.24;
        from.copy(leg.hip).applyEuler(hips.rotation).add(hips.position);
        reach(leg, from, to);
        leg.sole.position.copy(to);
        leg.sole.rotation.x = lifted * 0.35 * Math.cos(Math.PI * part);
      }
    },
  };
}

/** The scout: a camera drone on folding carbon arms, with a gimbal under its nose. */
function nimbus(): Machine {
  const moves = atEase(), group = new Group(), accent = newAccent(), body = new Group();
  add(body, hull([[-0.72, 0.0], [-0.62, -0.14], [0.5, -0.16], [0.78, -0.04], [0.74, 0.08], [0.42, 0.2], [-0.5, 0.2], [-0.72, 0.12]], 0.48, 0.09), cover);
  add(body, box(0.36, 0.15, 0.78, 0.055), accent, 0, 0.23, -0.16);
  add(body, box(0.12, 0.03, 0.2, 0.012), joint, 0, 0.31, -0.3);
  add(body, box(0.5, 0.045, 1.0, 0.02), alloy, 0, 0.01);
  add(body, box(0.32, 0.1, 0.06, 0.028), glass, 0, 0.02, 0.76);
  for (const x of [-0.09, 0.09]) add(body, rod(0.03, 0.03, 20), steel, x, 0.02, 0.785).rotation.x = Math.PI / 2;
  add(body, rod(0.07, 0.05, 28), alloy, 0, 0.25, 0.4);
  add(body, new SphereGeometry(0.066, 24, 14), joint, 0, 0.28, 0.4);
  const props: Group[] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * 1.02, z = sz * 0.88;
    motor(body, 0.09, 0.14, sx * 0.25, 0.04, sz * 0.4);
    bar(body, joint, [sx * 0.24, 0.04, sz * 0.4], [x, 0.1, z], 0.055);
    for (const k of [0.25, 0.8]) between(body, () => rod(0.064, 0.06, 20), alloy, [sx * (0.24 + 0.78 * k) - sx * 0.02, 0.04 + 0.06 * k, sz * (0.4 + 0.48 * k) - sz * 0.012], [sx * (0.24 + 0.78 * k) + sx * 0.02, 0.043 + 0.06 * k, sz * (0.4 + 0.48 * k) + sz * 0.012]);
    add(body, rod(0.12, 0.17, 32), alloy, x, 0.13, z);
    add(body, rod(0.124, 0.05, 32), joint, x, 0.1, z);
    add(body, new SphereGeometry(0.035, 14, 10), sz > 0 ? lit : steel, x, 0.01, z).castShadow = false;
    const spin = loose(new Group());
    spin.position.set(x, 0.25, z);
    for (const turn of [0, Math.PI]) {
      const blade = new Group();
      blade.rotation.y = turn;
      add(blade, box(0.6, 0.012, 0.09, 0.005), joint, 0.33, 0, 0.012).rotation.x = 0.22;
      blade.userData.fixed = true;
      spin.add(blade);
    }
    add(spin, rod(0.045, 0.06, 20), alloy);
    const disc = add(spin, new CircleGeometry(0.64, 48), blur);
    disc.rotation.x = -Math.PI / 2;
    disc.castShadow = disc.receiveShadow = false;
    props.push(spin);
    body.add(spin);
  }
  for (const s of [-1, 1]) {
    bar(body, joint, [s * 0.2, -0.1, 0.18], [s * 0.42, -0.56, 0.22], 0.022);
    bar(body, joint, [s * 0.2, -0.1, -0.3], [s * 0.42, -0.56, -0.34], 0.022);
    bar(body, alloy, [s * 0.42, -0.56, 0.46], [s * 0.42, -0.56, -0.58], 0.026);
  }
  // The camera hangs in a yoke and keeps level while the drone banks.
  const gimbal = new Group(), eye = new Group();
  gimbal.position.set(0, -0.2, 0.42);
  gimbal.rotation.order = "ZYX";
  add(gimbal, rod(0.075, 0.08, 24), alloy);
  for (const s of [-1, 1]) add(gimbal, box(0.03, 0.25, 0.08, 0.012), alloy, s * 0.17, -0.14);
  add(gimbal, box(0.36, 0.035, 0.08, 0.012), alloy, 0, -0.03);
  eye.position.y = -0.2;
  add(eye, new SphereGeometry(0.145, 32, 24), cover);
  add(eye, rod(0.085, 0.06, 32), joint, 0, 0, 0.13).rotation.x = Math.PI / 2;
  add(eye, rod(0.068, 0.07, 32), glass, 0, 0, 0.135).rotation.x = Math.PI / 2;
  add(eye, new TorusGeometry(0.077, 0.008, 8, 36), lit, 0, 0, 0.164).castShadow = false;
  gimbal.add(eye);
  body.add(gimbal);
  body.rotation.order = "YXZ";
  group.add(body);
  return {
    id: "nimbus", group, accent, moves, top: 3.6,
    tick(t, x, y) {
      const { power, bank, pitch } = moves, calm = 1 - power;
      body.position.set(Math.sin(t * 0.7) * 0.25 * calm, 2.85 + Math.sin(t * 1.3) * 0.1, 0);
      body.rotation.set(0.05 + Math.sin(t * 0.9) * 0.05 + pitch, x * 0.3 * calm, (Math.cos(t * 0.7) * -0.12 - x * 0.1) * calm + bank);
      gimbal.rotation.set(-body.rotation.x, x * 0.5, -Math.atan2(Math.sin(body.rotation.z), Math.cos(body.rotation.z)) * 0.75);
      eye.rotation.x = 0.25 - y * 0.35;
      props.forEach((p, i) => { p.rotation.y = t * (i === 0 || i === 3 ? 41 : -41); });
    },
  };
}

/** The builder: a six-axis factory arm, welding. */
function forge(): Machine {
  const moves = atEase(), group = new Group(), accent = newAccent();
  add(group, box(1.5, 0.1, 1.5, 0.03), joint, 0, 0.05);
  add(group, rod(0.56, 0.26, 48), cover, 0, 0.22);
  add(group, rod(0.6, 0.06, 48), alloy, 0, 0.37);
  for (const x of [-0.62, 0.62]) for (const z of [-0.62, 0.62]) add(group, rod(0.05, 0.06, 6), steel, x, 0.12, z);
  const turret = new Group();
  turret.position.y = 0.4;
  add(turret, rod(0.5, 0.2, 48), joint, 0, 0.1);
  add(turret, hull([[-0.52, 0.16], [0.42, 0.16], [0.44, 0.5], [0.2, 0.92], [-0.12, 0.92], [-0.5, 0.6]], 0.5, 0.1), cover, -0.08);
  add(turret, rod(0.17, 0.42, 32), joint, 0, 0.45, -0.5);
  const shoulder = new Group();
  shoulder.position.set(0.06, 0.68, 0.12);
  motor(shoulder, 0.3, 0.72, 0, 0, 0);
  add(shoulder, hull([[-0.24, -0.12], [0.24, -0.12], [0.17, 0.7], [0.16, 1.42], [-0.16, 1.42], [-0.19, 0.7]], 0.26, 0.09), cover, 0.24);
  add(shoulder, box(0.05, 0.86, 0.12, 0.02), alloy, 0.385, 0.68);
  // The counterweight spring behind the arm.
  bar(shoulder, alloy, [-0.14, 0.02, -0.34], [-0.06, 0.62, -0.26], 0.1);
  bar(shoulder, steel, [-0.06, 0.62, -0.26], [0.06, 1.06, -0.12], 0.04);
  const elbow = new Group();
  elbow.position.y = 1.42;
  motor(elbow, 0.23, 0.62, 0.1, 0, 0);
  add(elbow, box(0.4, 0.44, 0.5, 0.14), cover, -0.04, 0.04, -0.06);
  add(elbow, rod(0.13, 0.26, 28), joint, -0.04, 0.02, -0.4).rotation.x = Math.PI / 2;
  add(elbow, rod(0.165, 0.92, 40), accent, -0.04, 0.68, 0);
  for (const y of [0.3, 1.1]) add(elbow, rod(0.18, 0.05, 40), alloy, -0.04, y, 0);
  cable(elbow, [[-0.28, -0.1, -0.2], [-0.36, 0.3, -0.24], [-0.24, 0.72, -0.2], [-0.3, 1.02, -0.12], [-0.14, 1.22, -0.04]], 0.034);
  const wrist = new Group();
  wrist.position.set(-0.04, 1.24, 0);
  motor(wrist, 0.135, 0.34, 0, 0, 0);
  add(wrist, rod(0.1, 0.2, 32), alloy, 0, 0.18);
  add(wrist, rod(0.12, 0.05, 32), joint, 0, 0.3);
  add(wrist, box(0.15, 0.15, 0.17, 0.04), cover, 0, 0.4);
  bar(wrist, alloy, [0, 0.46, 0], [0, 0.66, 0.05], 0.035);
  bar(wrist, joint, [0, 0.66, 0.05], [0, 0.84, 0.17], 0.026);
  add(wrist, rod(0.05, 0.05, 24), glass, 0, 0.42, 0.1).rotation.x = Math.PI / 2;
  const tip = loose(add(wrist, new SphereGeometry(0.03, 12, 10), lit, 0, 0.87, 0.19));
  tip.castShadow = false;
  // Sparks: each flies out, falls and starts again.
  const count = 50, seeds = Array.from({ length: count }, () => [Math.random(), (Math.random() - 0.5) * 2.4, Math.random() * 1.6 + 0.5, (Math.random() - 0.5) * 2.4]);
  const places = new Float32BufferAttribute(new Float32Array(count * 3), 3), geometry = new Geometry();
  geometry.setAttribute("position", places);
  const sparks = new Points(geometry, new PointsMaterial({ color: 0xff5a1f, size: 0.05, toneMapped: false }));
  sparks.frustumCulled = false;
  elbow.add(wrist);
  shoulder.add(elbow);
  turret.add(shoulder);
  group.add(turret, sparks);
  const at = new Vector3();
  return {
    id: "forge", group, accent, moves, top: 3.2,
    tick(t, x) {
      // Move, stop and weld, move on: the way these arms work.
      const beat = t * 0.45, stop = Math.floor(beat), go = rise(beat - stop, 0, 0.35);
      const pose = (k: number, turn: number) => Math.sin(k * 2.4 + turn);
      const mix = (turn: number) => pose(stop - 1, turn) + (pose(stop, turn) - pose(stop - 1, turn)) * go;
      turret.rotation.y = mix(0) * 0.7 + x * 0.15;
      shoulder.rotation.x = -0.12 + mix(1.3) * 0.22;
      elbow.rotation.x = 1.5 + mix(2.1) * 0.3;
      wrist.rotation.x = 0.85 + mix(3.2) * 0.35;
      const welding = go >= 1;
      sparks.visible = welding;
      tip.scale.setScalar(welding ? 1.7 + Math.sin(t * 47) * 0.6 : 0.6);
      group.updateWorldMatrix(true, true);
      group.worldToLocal(tip.getWorldPosition(at));
      seeds.forEach(([start, vx, vy, vz], i) => {
        const age = ((t * 1.5 + start) % 1) * 0.8;
        places.setXYZ(i, at.x + vx * age, Math.max(at.y + vy * age - 4.6 * age * age, 0.02), at.z + vz * age);
      });
      places.needsUpdate = true;
    },
  };
}

/** The one with the job: a driverless electric delivery truck. It pulls up, opens its side and drives on. */
function harbor(): Machine {
  const moves = atEase(), group = new Group(), accent = newAccent();
  const truck = new Group(), body = new Group(), door = new Group();
  // Turned so that its nose and its open side both face the visitor.
  const TURN = 1.08, WHEEL = 0.5;
  truck.rotation.y = TURN;
  // Shell: a sill, a nose, a tail and a roof round an open bay.
  add(body, hull([[-2.4, 0.5], [2.2, 0.46], [2.44, 0.62], [2.46, 0.9], [-2.4, 0.9]], 1.9, 0.07), joint);
  add(body, hull([[0.9, 0.86], [2.44, 0.86], [2.5, 1.12], [2.36, 1.5], [1.78, 2.5], [0.9, 2.5]], 1.9, 0.1), cover);
  add(body, hull([[-2.42, 0.86], [-0.7, 0.86], [-0.7, 2.5], [-2.42, 2.5]], 1.9, 0.1), cover);
  add(body, hull([[-2.42, 2.46], [1.8, 2.46], [1.52, 2.7], [1.2, 2.8], [-2.2, 2.8], [-2.42, 2.68]], 1.9, 0.09), cover);
  // The face: black glass, a light bar, headlamps and two cameras. There is no seat behind it.
  add(body, hull([[2.41, 1.52], [1.86, 2.46], [1.74, 2.42], [2.28, 1.48]], 1.62, 0.03), glass);
  add(body, box(1.56, 0.045, 0.05, 0.02), lit, 0, 1.2, 2.485).castShadow = false;
  add(body, box(1.5, 0.24, 0.08, 0.035), glass, 0, 1.03, 2.45);
  for (const s of [-1, 1]) {
    for (const x of [0.5, 0.64]) add(body, box(0.09, 0.13, 0.04, 0.02), lamp, s * x, 1.03, 2.49).castShadow = false;
    add(body, rod(0.05, 0.03, 24), steel, s * 0.1, 1.03, 2.49).rotation.x = Math.PI / 2;
    // Lidar on the roof corners and a camera where a mirror would be.
    add(body, rod(0.13, 0.05, 28), alloy, s * 0.74, 2.82, 1.2);
    add(body, rod(0.115, 0.13, 28), glass, s * 0.74, 2.9, 1.2);
    add(body, rod(0.13, 0.03, 28), alloy, s * 0.74, 2.98, 1.2);
    bar(body, joint, [s * 0.9, 2.1, 1.62], [s * 1.14, 2.14, 1.74], 0.03);
    add(body, box(0.1, 0.14, 0.2, 0.04), cover, s * 1.17, 2.14, 1.76);
    add(body, box(0.03, 0.34, 0.06, 0.012), lit, s * 0.8, 1.7, -2.42).castShadow = false;
    // Aluminium rubbing strip, and black arches for the wheels.
    add(body, box(0.04, 0.09, 1.7, 0.015), alloy, s * 0.955, 0.72);
    for (const z of [-1.55, 1.55]) add(body, rod(0.64, 0.05, 48), joint, s * 0.94, 0.56, z).rotation.z = Math.PI / 2;
  }
  // Roof: a battery cooler and an aluminium rail each side.
  add(body, box(1.0, 0.12, 1.3, 0.04), joint, 0, 2.84, -1.2);
  for (let i = 0; i < 9; i++) add(body, block(0.86, 0.02, 0.03), alloy, 0, 2.91, -1.68 + i * 0.12);
  for (const x of [-0.84, 0.84]) add(body, box(0.05, 0.05, 2.9, 0.02), alloy, x, 2.83, -0.6);
  // The bay: a back wall, two shelves, a strip of light and the parcels.
  add(body, block(0.05, 1.62, 1.7), joint, 0.3, 1.68, 0.1);
  for (const y of [0.92, 1.68]) add(body, box(1.2, 0.05, 1.62, 0.015), alloy, -0.3, y, 0.1);
  add(body, box(0.04, 0.04, 1.5, 0.015), lamp, -0.8, 2.42, 0.1).castShadow = false;
  for (const [y, z, h, d] of [[0.95, -0.37, 0.52, 0.5], [0.95, 0.17, 0.38, 0.44], [0.95, 0.64, 0.6, 0.36], [1.71, -0.42, 0.36, 0.4], [1.71, 0.1, 0.52, 0.5], [1.71, 0.62, 0.42, 0.4]]) {
    add(body, box(0.7, h, d, 0.03), accent, -0.5, y + h / 2, z);
    add(body, block(0.71, h + 0.01, 0.045), joint, -0.5, y + h / 2, z);
  }
  // The door slides back along the outside.
  add(door, box(0.06, 1.68, 1.66, 0.028), cover);
  add(door, box(0.07, 0.05, 1.5, 0.015), alloy, 0, -0.62);
  add(door, box(0.075, 0.24, 0.06, 0.02), joint, 0, -0.1, 0.68);
  add(door, box(0.07, 0.1, 1.5, 0.015), accent, 0, 0.62);
  body.add(door);
  truck.add(body);

  const wheels = [-1, 1].flatMap((s) => [-1.55, 1.55].map((z) => {
    const steer = new Group(), spin = loose(new Group()), hub = new Group();
    steer.position.set(s * 0.86, WHEEL, z);
    hub.rotation.z = Math.PI / 2;
    add(hub, rod(WHEEL - 0.03, 0.26, 48), rubber);
    for (const y of [-0.08, 0.08]) add(hub, new TorusGeometry(WHEEL - 0.08, 0.08, 12, 48), rubber, 0, y).rotation.x = Math.PI / 2;
    add(hub, rod(0.31, 0.3, 40), alloy);
    add(hub, rod(0.24, 0.31, 40), joint);
    for (let i = 0; i < 5; i++) {
      const spoke = add(hub, box(0.075, 0.33, 0.27, 0.02), alloy, Math.sin((i / 5) * Math.PI * 2) * 0.15, 0, Math.cos((i / 5) * Math.PI * 2) * 0.15);
      spoke.rotation.y = (i / 5) * Math.PI * 2;
    }
    add(hub, rod(0.075, 0.35, 24), lit).castShadow = false;
    hub.userData.fixed = true;
    spin.add(hub);
    steer.add(spin);
    truck.add(steer);
    return { steer, spin, front: z > 0 };
  }));
  group.add(truck);
  return {
    id: "harbor", group, accent, moves, top: 3.35,
    tick(t, x) {
      const { power } = moves, beat = (t * 0.085) % 1;
      const go = rise(beat, 0.04, 0.24), back = rise(beat, 0.64, 0.86);
      const drive = (go - back) * 1.25 * power;
      truck.position.set(Math.sin(TURN) * drive, 0, Math.cos(TURN) * drive);
      // It squats when it sets off and dips when it brakes.
      const push = (Math.sin(go * Math.PI * 2) - Math.sin(back * Math.PI * 2)) * power;
      body.rotation.set(-push * 0.028, 0, Math.sin(t * 1.4) * 0.003);
      body.position.y = Math.sin(t * 1.9) * 0.008;
      const open = 1 - power * (1 - rise(beat, 0.27, 0.36) + rise(beat, 0.52, 0.61));
      door.position.set(-0.955 - 0.05 * Math.min(open * 6, 1), 1.68, 0.1 - open * 1.6);
      for (const w of wheels) {
        w.spin.rotation.x = drive / WHEEL;
        if (w.front) w.steer.rotation.y = Math.sin(t * 0.7) * 0.16 * power + x * 0.12;
      }
    },
  };
}

/** The cleaner: a floor scrubber for halls and stations. */
function sable(): Machine {
  const group = new Group(), accent = newAccent(), body = new Group();
  add(body, hull([[-0.95, 0.24], [0.8, 0.24], [0.98, 0.42], [0.9, 0.95], [0.62, 1.3], [-0.7, 1.42], [-0.95, 1.2]], 1.24, 0.12), cover);
  add(body, hull([[-0.9, 0.12], [0.95, 0.12], [1.06, 0.22], [1.04, 0.36], [-0.9, 0.36]], 1.34, 0.05), joint);
  add(body, box(0.9, 0.1, 0.9, 0.045), accent, 0, 1.4, -0.16).rotation.x = 0.09;
  add(body, box(0.05, 0.08, 1.5, 0.02), alloy, -0.63, 0.62, -0.05);
  add(body, box(0.05, 0.08, 1.5, 0.02), alloy, 0.63, 0.62, -0.05);
  // A face that slopes back, with a light bar and two cameras.
  const face = new Group();
  face.position.set(0, 0.98, 0.87);
  face.rotation.x = -0.6;
  add(face, box(0.92, 0.42, 0.08, 0.035), glass);
  add(face, box(0.56, 0.03, 0.02, 0.008), lit, 0, 0.1, 0.045).castShadow = false;
  for (const x of [-0.16, 0.16]) add(face, rod(0.05, 0.02, 24), steel, x, -0.05, 0.045).rotation.x = Math.PI / 2;
  body.add(face);
  add(body, rod(0.13, 0.05, 28), alloy, 0, 1.45, 0.42);
  const lidar = new Group();
  lidar.position.set(0, 1.53, 0.42);
  add(lidar, rod(0.115, 0.12, 28), glass);
  add(lidar, box(0.05, 0.05, 0.02, 0.008), lit, 0, 0, 0.11).castShadow = false;
  body.add(lidar);
  // Handle at the back for the times a person moves it, and the rubber blade that dries the floor.
  for (const x of [-0.42, 0.42]) bar(body, alloy, [x, 1.2, -0.92], [x, 1.62, -1.12], 0.03);
  bar(body, alloy, [-0.42, 1.62, -1.12], [0.42, 1.62, -1.12], 0.034);
  add(body, box(1.56, 0.12, 0.08, 0.03), rubber, 0, 0.1, -1.05);
  for (const x of [-0.5, 0.5]) bar(body, alloy, [x, 0.3, -0.85], [x, 0.14, -1.05], 0.03);
  for (const x of [-0.6, 0.6]) {
    const axle = add(body, rod(0.24, 0.16, 36), rubber, x, 0.24, -0.45);
    axle.rotation.z = Math.PI / 2;
    add(body, rod(0.13, 0.18, 28), alloy, x, 0.24, -0.45).rotation.z = Math.PI / 2;
  }
  const brushes = [-0.56, 0.56].map((x) => {
    const spin = new Group();
    spin.position.set(x, 0.1, 0.86);
    add(spin, rod(0.3, 0.07, 36), joint, 0, 0.05);
    for (let i = 0; i < 14; i++) {
      const bristle = add(spin, block(0.05, 0.07, 0.2), i % 2 ? rubber : steel, Math.sin((i / 7) * Math.PI) * 0.32, 0, Math.cos((i / 7) * Math.PI) * 0.32);
      bristle.rotation.y = (i / 7) * Math.PI;
    }
    group.add(spin);
    return spin;
  });
  group.add(body);
  return {
    id: "sable", group, accent, moves: atEase(), top: 2.1,
    tick(t, x) {
      brushes.forEach((b, i) => { b.rotation.y = t * (i ? 5 : -5); });
      lidar.rotation.y = t * 4;
      body.position.y = Math.sin(t * 9) * 0.004;
      body.rotation.y = x * 0.08;
    },
  };
}

/** The grower: a field robot that runs on sunlight and picks weeds from between the rows. */
function juno(): Machine {
  const group = new Group(), accent = newAccent(), body = new Group();
  // A slim spine with the electronics, on four tall wheels.
  add(body, hull([[-1.0, 0.98], [0.95, 0.98], [1.12, 1.1], [1.06, 1.32], [0.8, 1.42], [-0.9, 1.42], [-1.04, 1.3]], 0.62, 0.09), cover);
  add(body, box(0.4, 0.16, 0.1, 0.045), glass, 0, 1.2, 1.09);
  add(body, box(0.26, 0.022, 0.02, 0.008), lit, 0, 1.24, 1.145).castShadow = false;
  for (const x of [-0.08, 0.08]) add(body, rod(0.03, 0.02, 20), steel, x, 1.18, 1.142).rotation.x = Math.PI / 2;
  for (const s of [-1, 1]) for (const z of [-0.78, 0.78]) {
    bar(body, alloy, [s * 0.26, 1.2, z], [s * 0.86, 1.16, z], 0.055);
    bar(body, alloy, [s * 0.86, 1.18, z], [s * 0.86, 0.42, z], 0.055);
    add(body, box(0.18, 0.24, 0.24, 0.07), cover, s * 0.86, 1.14, z);
    motor(body, 0.13, 0.12, s * 0.9, 0.42, z);
    const w = new Group();
    w.position.set(s * 1.04, 0.42, z);
    w.rotation.z = Math.PI / 2;
    add(w, new TorusGeometry(0.34, 0.085, 12, 44), rubber).rotation.x = Math.PI / 2;
    for (let i = 0; i < 18; i++) {
      const lug = add(w, block(0.05, 0.2, 0.05), rubber, Math.sin((i / 9) * Math.PI) * 0.415, 0, Math.cos((i / 9) * Math.PI) * 0.415);
      lug.rotation.y = (i / 9) * Math.PI;
    }
    for (let i = 0; i < 3; i++) add(w, block(0.6, 0.03, 0.05), alloy).rotation.y = (i / 3) * Math.PI;
    add(w, rod(0.09, 0.12, 24), alloy);
    w.userData.fixed = true;
    body.add(w);
  }
  // The solar roof, tipped towards the light.
  const roof = new Group();
  roof.position.set(0, 1.86, -0.06);
  roof.rotation.x = 0.16;
  add(roof, box(1.96, 0.06, 1.9, 0.025), alloy);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) add(roof, block(0.44, 0.02, 0.42), glass, -0.69 + i * 0.46, 0.035, -0.66 + j * 0.44);
  body.add(roof);
  for (const x of [-0.2, 0.2]) for (const z of [-0.6, 0.55]) bar(body, joint, [x, 1.38, z], [x * 1.8, 1.86 - z * 0.16, z], 0.03);
  add(body, box(0.5, 0.26, 0.62, 0.05), accent, 0, 1.55, -0.1);
  // Two small arms that reach down for the weeds.
  const arms = [-0.3, 0.3].map((x, i) => {
    const upper = new Group(), lower = new Group();
    add(upper, rod(0.075, 0.1, 24), joint).rotation.z = Math.PI / 2;
    add(upper, pill(0.034, 0.46), alloy, 0, -0.2);
    add(lower, rod(0.055, 0.09, 24), joint).rotation.z = Math.PI / 2;
    add(lower, pill(0.026, 0.42), alloy, 0, -0.19);
    for (const s of [-1, 1]) add(lower, box(0.02, 0.12, 0.05, 0.008), lit, s * 0.03, -0.42).rotation.z = s * 0.24;
    body.add(upper, lower);
    return { from: new Vector3(x, 0.96, 0.25 - i * 0.5), upper, lower, a: 0.42, b: 0.44, bend: new Vector3(0, 0, i ? -1 : 1), late: i * 1.7 };
  });
  group.add(body);
  const to = new Vector3();
  return {
    id: "juno", group, accent, moves: atEase(), top: 2.45,
    tick(t, x) {
      for (const arm of arms) {
        const at = t * 1.5 + arm.late, down = Math.max(0, Math.sin(at * 2));
        reach(arm, arm.from, to.set(arm.from.x + Math.sin(at * 0.7) * 0.22, 0.62 - down * 0.32, arm.from.z + Math.cos(at) * 0.2));
      }
      roof.rotation.x = 0.16 + Math.sin(t * 0.3) * 0.04;
      body.rotation.y = x * 0.06;
    },
  };
}

/** The diver: an inspection robot for hulls, piers and pipes. It hangs in the air as it would in water. */
function reef(): Machine {
  const group = new Group(), accent = newAccent(), body = new Group();
  // An open frame, a float on top and the sealed tubes between.
  for (const s of [-1, 1]) {
    add(body, hull([[-0.95, -0.52], [0.95, -0.52], [0.95, -0.4], [0.62, -0.32], [0.74, 0.3], [-0.74, 0.3], [-0.62, -0.32], [-0.95, -0.4]], 0.07, 0.02), cover, s * 0.68);
    add(body, box(0.12, 0.05, 1.9, 0.02), alloy, s * 0.68, -0.55);
    const tube = add(body, pill(0.13, 1.24), alloy, s * 0.34, -0.3, -0.05);
    tube.rotation.x = Math.PI / 2;
  }
  for (const z of [-0.6, 0.6]) bar(body, alloy, [-0.68, -0.46, z], [0.68, -0.46, z], 0.035);
  add(body, hull([[-0.84, 0.26], [0.8, 0.26], [0.92, 0.36], [0.8, 0.56], [-0.72, 0.56], [-0.86, 0.44]], 1.46, 0.09), accent);
  for (const x of [-0.36, 0.36]) add(body, rod(0.2, 0.03, 36), joint, x, 0.57, -0.05);
  add(body, box(0.5, 0.05, 0.12, 0.02), cover, 0, 0.58, -0.5);
  const hullTube = add(body, pill(0.24, 1.36), joint, 0, 0.0, 0.05);
  hullTube.rotation.x = Math.PI / 2;
  add(body, rod(0.25, 0.08, 40), alloy, 0, 0, 0.56).rotation.x = Math.PI / 2;
  add(body, new SphereGeometry(0.225, 32, 24), glass, 0, 0, 0.64);
  const eye = loose(add(body, new TorusGeometry(0.09, 0.016, 10, 36), lit, 0, 0, 0.85));
  eye.castShadow = false;
  for (const s of [-1, 1]) {
    add(body, rod(0.085, 0.14, 28), joint, s * 0.44, 0.06, 0.78).rotation.x = Math.PI / 2;
    add(body, rod(0.068, 0.02, 28), lamp, s * 0.44, 0.06, 0.855).rotation.x = Math.PI / 2;
  }
  // Six thrusters: two that lift and four that push, set at an angle.
  const blades: Group[] = [];
  const thruster = (x: number, y: number, z: number, tilt: number, turn: number) => {
    const g = new Group(), spin = loose(new Group());
    g.position.set(x, y, z);
    g.rotation.set(tilt, 0, turn);
    add(g, new TorusGeometry(0.17, 0.035, 12, 40), joint).rotation.x = Math.PI / 2;
    add(g, rod(0.05, 0.16, 20), alloy);
    for (let i = 0; i < 3; i++) {
      const blade = add(spin, box(0.27, 0.012, 0.07, 0.005), steel);
      blade.rotation.y = (i / 3) * Math.PI;
    }
    g.add(spin);
    blades.push(spin);
    body.add(g);
  };
  for (const x of [-0.36, 0.36]) thruster(x, 0.6, -0.05, 0, 0);
  for (const s of [-1, 1]) for (const z of [-0.72, 0.4]) thruster(s * 0.86, -0.08, z, Math.PI / 2, s * 0.7);
  // A gripper under the camera.
  bar(body, alloy, [0.2, -0.42, 0.5], [0.2, -0.42, 1.02], 0.04);
  add(body, rod(0.065, 0.12, 24), joint, 0.2, -0.42, 1.04).rotation.x = Math.PI / 2;
  const jaws = [-1, 1].map((s) => {
    const jaw = new Group();
    jaw.position.set(0.2 + s * 0.035, -0.42, 1.1);
    add(jaw, box(0.035, 0.06, 0.24, 0.012), alloy, 0, 0, 0.11);
    body.add(jaw);
    return { jaw, s };
  });
  group.add(body);
  return {
    id: "reef", group, accent, moves: atEase(), top: 2.5,
    tick(t, x, y) {
      body.position.set(Math.sin(t * 0.5) * 0.08, 1.4 + Math.sin(t * 0.9) * 0.1, 0);
      body.rotation.set(Math.sin(t * 0.7) * 0.05 - y * 0.12, x * 0.25, Math.sin(t * 0.6) * 0.045);
      blades.forEach((b, i) => { b.rotation.y = t * (i % 2 ? 14 : -14); });
      for (const { jaw, s } of jaws) jaw.rotation.y = s * (0.18 + Math.sin(t * 1.3) * 0.14);
    },
  };
}

/** Built one at a time, so that a page only makes the robots it shows. */
const ready = (make: () => Machine) => () => { const robot = make(); compact(robot.group); return robot; };
export const BUILD: Record<RobotId, () => Machine> = {
  atlas: ready(atlas), kite: ready(kite), nimbus: ready(nimbus), harbor: ready(harbor),
  forge: ready(forge), sable: ready(sable), juno: ready(juno), reef: ready(reef),
};
/** Everyone, for the machine finder. */
export const createRobots = (): Machine[] => Object.values(BUILD).map((make) => make());
/** The five in the story at the top of the landing page, in the order it uses them. */
export const createFleet = (): Machine[] => HEROES.map((id) => BUILD[id]());
