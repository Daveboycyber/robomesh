import {
  CapsuleGeometry, CatmullRomCurve3, CircleGeometry, Group, type MeshStandardMaterial, type Object3D, SphereGeometry,
  TorusGeometry, TubeGeometry, Vector3,
} from "three";
import { bar, block, blur, cable, hull, lit, motor, type P, pill } from "./fleet";
import { add, alloy, black, box, compact, cover, face, glass, joint, lamp, loose, newAccent, rod, rubber, steel } from "./robots";

/*
 * Likenesses of the open machines on the landing page, in the same parts and finish as our own robots.
 * They are drawings of the kind of machine, not copies of anyone's model or logo. They face +z.
 */
export interface Model { group: Group; accent: MeshStandardMaterial; tick(t: number): void }

const start = () => ({ group: new Group(), accent: newAccent() });
const QUARTER = Math.PI / 2;

/** A camera lens looking along +z. */
function lens(parent: Object3D, r: number, x: number, y: number, z: number) {
  add(parent, rod(r, 0.06, 28), steel, x, y, z).rotation.x = QUARTER;
  add(parent, rod(r * 0.78, 0.075, 28), glass, x, y, z).rotation.x = QUARTER;
}
/** A tyre with a tread, on an aluminium rim with five spokes. */
function tyre(parent: Object3D, x: number, y: number, z: number, r: number, w: number, lugs = 18) {
  const g = new Group();
  g.position.set(x, y, z);
  g.rotation.z = QUARTER;
  add(g, rod(r * 0.95, w, 40), rubber);
  for (let i = 0; i < lugs; i++) {
    const a = (i / lugs) * Math.PI * 2;
    for (const half of [-1, 1]) {
      const at = a + (half * Math.PI) / lugs / 2;
      add(g, block(0.05, w * 0.48, r * 0.16), rubber, Math.cos(at) * r * 0.96, half * w * 0.26, Math.sin(at) * r * 0.96).rotation.y = -at;
    }
  }
  add(g, rod(r * 0.68, w + 0.012, 36), alloy);
  add(g, rod(r * 0.58, w + 0.02, 36), joint);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    add(g, block(r * 0.56, w + 0.035, r * 0.13), alloy, Math.cos(a) * r * 0.32, 0, Math.sin(a) * r * 0.32).rotation.y = -a;
  }
  add(g, rod(r * 0.2, w + 0.06, 20), steel);
  g.userData.fixed = true;
  parent.add(g);
}
/** A small servo lying across the arm, with its round horn on both sides. */
function servo(parent: Object3D, y = 0, z = 0) {
  add(parent, box(0.27, 0.27, 0.42, 0.03), black, 0, y, z - 0.07);
  add(parent, block(0.275, 0.02, 0.425), joint, 0, y + 0.06, z - 0.07);
  add(parent, rod(0.115, 0.4, 28), alloy, 0, y, z).rotation.z = QUARTER;
  add(parent, rod(0.045, 0.42, 16), joint, 0, y, z).rotation.z = QUARTER;
}

/** SO-101: a small printed arm on a desk board, sorting parts. */
function arm(): Model {
  const { group, accent } = start();
  add(group, box(1.7, 0.08, 1.7, 0.035), cover, 0, 0.04);
  add(group, box(1.62, 0.015, 1.62, 0.005), joint, 0, 0.085);
  for (const x of [-0.72, 0.72]) for (const z of [-0.72, 0.72]) add(group, rod(0.035, 0.03, 16), steel, x, 0.095, z);
  // Two clamps hold it to the bench, and a driver board feeds the motors.
  for (const x of [-0.5, 0.5]) { add(group, box(0.2, 0.12, 0.2, 0.03), alloy, x, 0.14, -0.72); add(group, rod(0.035, 0.34, 16), steel, x, 0.3, -0.72); add(group, box(0.18, 0.035, 0.05, 0.015), black, x, 0.47, -0.72); }
  add(group, box(0.32, 0.04, 0.42, 0.01), joint, -0.55, 0.12, -0.2);
  for (let i = 0; i < 4; i++) add(group, block(0.05, 0.05, 0.05), i % 2 ? steel : black, -0.64 + i * 0.06, 0.16, -0.08);
  add(group, block(0.03, 0.02, 0.03), lit, -0.46, 0.15, -0.32).castShadow = false;
  // The parts it is sorting.
  add(group, box(0.5, 0.06, 0.42, 0.02), alloy, 0.42, 0.12, 0.52);
  for (const [x, z] of [[0.28, 0.44], [0.42, 0.58], [0.56, 0.45]]) add(group, box(0.09, 0.09, 0.09, 0.015), joint, x, 0.19, z);
  add(group, rod(0.32, 0.12, 48), cover, 0, 0.15, -0.2);
  add(group, box(0.4, 0.3, 0.46, 0.05), black, 0, 0.33, -0.22);

  const turn = new Group();
  turn.position.set(0, 0.48, -0.2);
  add(turn, rod(0.25, 0.05, 40), alloy, 0, 0.03);
  add(turn, rod(0.21, 0.06, 40), joint, 0, 0.08);
  for (const x of [-0.2, 0.2]) add(turn, hull([[-0.17, 0.08], [0.17, 0.08], [0.13, 0.36], [-0.13, 0.36]], 0.07, 0.025), cover, x);
  const upper = new Group();
  upper.position.y = 0.28;
  servo(upper);
  for (const x of [-0.17, 0.17]) add(upper, hull([[-0.12, -0.1], [0.12, -0.1], [0.14, 0.12], [0.085, 0.42], [0.12, 0.96], [-0.1, 0.96], [-0.075, 0.42]], 0.055, 0.02), accent, x);
  add(upper, box(0.3, 0.1, 0.1, 0.02), joint, 0, 0.42, 0);
  cable(upper, [[0.05, 0.12, -0.24], [0.06, 0.4, -0.2], [0.04, 0.72, -0.16]], 0.016);
  const lower = new Group();
  lower.position.y = 0.88;
  servo(lower);
  for (const x of [-0.14, 0.14]) add(lower, hull([[-0.11, -0.1], [0.11, -0.1], [0.12, 0.14], [0.07, 0.4], [0.1, 0.88], [-0.09, 0.88], [-0.06, 0.4]], 0.05, 0.018), cover, x);
  add(lower, box(0.24, 0.12, 0.09, 0.02), alloy, 0, 0.44, 0);
  cable(lower, [[-0.05, 0.12, -0.24], [-0.06, 0.42, -0.19], [-0.03, 0.72, -0.12]], 0.016);
  const hand = new Group();
  hand.position.y = 0.82;
  servo(hand);
  add(hand, rod(0.12, 0.08, 28), alloy, 0, 0.18);
  add(hand, box(0.34, 0.17, 0.24, 0.035), black, 0, 0.3);
  add(hand, box(0.12, 0.1, 0.09, 0.02), cover, 0, 0.32, 0.17);
  lens(hand, 0.034, 0, 0.32, 0.22);
  add(hand, hull([[-0.08, 0.36], [0.08, 0.36], [0.07, 0.6], [0.02, 0.82], [-0.02, 0.82], [-0.07, 0.6]], 0.06, 0.018), accent, -0.12);
  add(hand, block(0.02, 0.2, 0.07), rubber, -0.08, 0.68);
  const jaw = loose(new Group());
  add(jaw, hull([[-0.08, 0.36], [0.08, 0.36], [0.07, 0.6], [0.02, 0.82], [-0.02, 0.82], [-0.07, 0.6]], 0.06, 0.018), accent);
  add(jaw, block(0.02, 0.2, 0.07), rubber, -0.04, 0.68);
  hand.add(jaw);
  lower.add(hand); upper.add(lower); turn.add(upper); group.add(turn);
  return { group, accent, tick(t) {
    turn.rotation.y = 0.3 + Math.sin(t * 0.6) * 0.5;
    upper.rotation.x = -0.45 + Math.sin(t * 0.8) * 0.12;
    lower.rotation.x = 1.5 + Math.sin(t * 0.8 + 1) * 0.18;
    hand.rotation.x = 0.8 - Math.sin(t * 0.8) * 0.16;
    jaw.position.x = 0.15 + Math.sin(t * 1.6) * 0.05;
  } };
}

/** Open Source Rover: an aluminium frame on a rocker-bogie, with a camera mast. */
function rover(): Model {
  const { group, accent } = start(), R = 0.29;
  // The body: channel rails around an electronics box, with a solar deck.
  for (const x of [-0.42, 0.42]) {
    add(group, box(0.07, 0.13, 1.46, 0.015), alloy, x, 0.86);
    for (let i = 0; i < 9; i++) add(group, rod(0.028, 0.076, 14), joint, x, 0.86, -0.62 + i * 0.155).rotation.z = QUARTER;
  }
  for (const z of [-0.7, 0.7]) add(group, box(0.86, 0.13, 0.07, 0.015), alloy, 0, 0.86, z);
  add(group, box(0.74, 0.34, 1.26, 0.05), accent, 0, 0.92);
  add(group, box(0.76, 0.05, 1.28, 0.02), joint, 0, 0.98);
  for (const x of [-0.375, 0.375]) for (let i = 0; i < 4; i++) add(group, block(0.012, 0.1, 0.035), joint, x, 0.86, -0.16 + i * 0.08);
  add(group, box(0.98, 0.04, 1.14, 0.015), alloy, 0, 1.13, -0.16);
  add(group, box(0.92, 0.02, 1.08, 0.008), glass, 0, 1.155, -0.16);
  for (let i = 1; i < 4; i++) add(group, block(0.9, 0.006, 0.01), steel, 0, 1.167, -0.7 + i * 0.27);
  for (const x of [-0.15, 0.15]) add(group, block(0.01, 0.006, 1.06), steel, x, 1.167, -0.16);
  for (const x of [-0.24, 0.24]) lens(group, 0.05, x, 0.9, 0.745);
  add(group, box(0.26, 0.03, 0.02, 0.01), lit, 0, 0.9, 0.742).castShadow = false;
  // Rocker, bogie and six wheels. The corner wheels steer.
  for (const s of [-1, 1]) {
    const leg = (from: P, to: P) => bar(group, alloy, from, to, 0.04);
    const x = s * 0.6, out = s * 0.68, rock: P = [x, 0.86, 0.06], bogie: P = [x, 0.62, -0.42];
    motor(group, 0.1, 0.2, s * 0.52, 0.86, 0.06);
    leg(rock, [out, 0.8, 0.84]); leg(rock, bogie);
    motor(group, 0.075, 0.13, x, 0.62, -0.42);
    leg(bogie, [out, 0.6, -0.04]); leg(bogie, [out, 0.76, -0.84]);
    for (const z of [-0.84, 0.84]) {
      add(group, rod(0.07, 0.2, 24), joint, out, 0.76, z);
      add(group, rod(0.075, 0.03, 24), steel, out, 0.87, z);
      leg([out, 0.68, z], [out, R, z]);
    }
    leg([out, 0.6, -0.04], [out, R, -0.04]);
    for (const z of [-0.84, -0.04, 0.84]) { add(group, rod(0.075, 0.16, 24), joint, s * 0.7, R, z).rotation.z = QUARTER; tyre(group, s * 0.89, R, z, R, 0.26); }
  }
  cable(group, [[0.4, 0.9, 0.3], [0.54, 0.98, 0.46], [0.62, 0.86, 0.72]], 0.016);
  // Dish, antenna and mast.
  add(group, rod(0.03, 0.2, 14), steel, 0.3, 1.26, -0.5);
  const dish = add(group, new SphereGeometry(0.24, 36, 10, 0, Math.PI * 2, 0, 0.85), alloy, 0.3, 1.5, -0.5);
  dish.scale.y = -0.75; dish.rotation.x = 0.35;
  bar(group, black, [-0.4, 1.14, -0.62], [-0.46, 1.86, -0.68], 0.011);
  add(group, box(0.2, 0.1, 0.2, 0.03), joint, -0.22, 1.18, 0.34);
  add(group, rod(0.045, 0.72, 20), alloy, -0.22, 1.5, 0.34);
  for (const y of [1.34, 1.62]) add(group, rod(0.056, 0.04, 20), joint, -0.22, y, 0.34);
  const head = new Group();
  head.position.set(-0.22, 1.96, 0.34);
  add(head, rod(0.09, 0.12, 24), joint, 0, -0.12);
  add(head, box(0.56, 0.24, 0.28, 0.05), cover);
  add(head, box(0.5, 0.17, 0.05, 0.03), glass, 0, 0, 0.13);
  lens(head, 0.062, -0.14, 0, 0.16); lens(head, 0.062, 0.14, 0, 0.16); lens(head, 0.026, 0, 0.03, 0.155);
  add(head, box(0.3, 0.05, 0.16, 0.02), alloy, 0, 0.14);
  group.add(head);
  return { group, accent, tick(t) { head.rotation.set(Math.sin(t * 0.5) * 0.1, 0.2 + Math.sin(t * 0.7) * 0.6, 0); } };
}

/** Crazyflie: a bare circuit board with four small motors and a battery on top. */
function quad(): Model {
  const { group, accent } = start(), body = new Group();
  add(body, box(0.6, 0.035, 0.6, 0.012), joint).rotation.y = QUARTER / 2;
  add(body, box(0.5, 0.012, 0.36, 0.004), cover, 0, 0.022);
  // Chips, pins and lights on the board.
  for (const [x, z, w] of [[-0.24, 0.1, 0.09], [0.24, 0.06, 0.11], [0.22, -0.14, 0.07]]) add(body, block(w, 0.03, w), black, x, 0.04, z);
  for (const x of [-0.29, 0.29]) for (let i = 0; i < 6; i++) add(body, rod(0.009, 0.16, 8), steel, x, 0.06, -0.12 + i * 0.048);
  // Battery, straps and the ranging deck.
  add(body, box(0.36, 0.15, 0.56, 0.035), accent, 0, 0.12);
  for (const z of [-0.14, 0.14]) add(body, box(0.375, 0.162, 0.05, 0.015), joint, 0, 0.12, z);
  add(body, box(0.42, 0.025, 0.42, 0.01), cover, 0, 0.225);
  add(body, rod(0.09, 0.06, 28), alloy, 0, 0.265);
  add(body, rod(0.075, 0.075, 28), glass, 0, 0.265);
  cable(body, [[0.08, 0.13, -0.28], [0.12, 0.13, -0.38], [0.2, 0.05, -0.3]], 0.014);
  add(body, box(0.16, 0.09, 0.08, 0.02), cover, 0, 0.03, 0.42);
  lens(body, 0.032, 0, 0.03, 0.47);
  const blades: Group[] = [];
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const px = x * 0.72, pz = z * 0.72;
    for (const off of [-0.035, 0.035]) bar(body, off < 0 ? alloy : joint, [x * 0.24, off, z * 0.24], [px, off * 0.6, pz], 0.026);
    add(body, rod(0.105, 0.09, 28), cover, px, 0, pz);
    add(body, rod(0.082, 0.26, 28), alloy, px, 0.06, pz);
    add(body, rod(0.086, 0.025, 28), joint, px, 0.17, pz);
    add(body, rod(0.022, 0.12, 12), steel, px, 0.24, pz);
    bar(body, black, [px, -0.04, pz], [px * 1.06, -0.34, pz * 1.06], 0.02);
    add(body, new SphereGeometry(0.034, 14, 10), rubber, px * 1.06, -0.35, pz * 1.06);
    add(body, new SphereGeometry(0.022, 12, 8), z > 0 ? lit : lamp, x * 0.5, 0.05, z * 0.5).castShadow = false;
    const spin = new Group();
    spin.position.set(px, 0.29, pz);
    add(spin, rod(0.045, 0.05, 20), joint);
    for (const s of [-1, 1]) { const b = add(spin, box(0.42, 0.012, 0.085, 0.005), black, s * 0.23); b.rotation.x = s * 0.24; }
    const disc = add(spin, new CircleGeometry(0.45, 48), blur, 0, 0.005);
    disc.rotation.x = -QUARTER; disc.castShadow = disc.receiveShadow = false;
    blades.push(spin);
    body.add(spin);
  }
  group.add(body);
  return { group, accent, tick(t) {
    body.position.y = 1.1 + Math.sin(t * 1.6) * 0.09;
    body.rotation.set(0.14 + Math.sin(t) * 0.07, Math.sin(t * 0.5) * 0.2, Math.cos(t * 1.2) * 0.08);
    blades.forEach((b, i) => { b.rotation.y = 0.5 + i + t * (i % 2 ? 30 : -30); });
  } };
}

/** OpenBot: a small four-wheel car that carries a phone as its brain. */
function phoneCar(): Model {
  const { group, accent } = start(), R = 0.31;
  add(group, box(0.8, 0.1, 1.5, 0.03), alloy, 0, 0.34);
  add(group, hull([[-0.8, 0.38], [0.74, 0.38], [0.86, 0.5], [0.72, 0.62], [0.36, 0.74], [-0.56, 0.74], [-0.82, 0.62]], 0.78, 0.05), cover);
  add(group, hull([[-0.66, 0.7], [0.32, 0.7], [0.2, 0.84], [-0.5, 0.84]], 0.6, 0.04), accent);
  for (let i = 0; i < 5; i++) add(group, block(0.42, 0.012, 0.035), joint, 0, 0.842, -0.5 + i * 0.07);
  // Bumpers, lamps and the two round eyes of a distance sensor.
  add(group, box(0.74, 0.09, 0.09, 0.035), joint, 0, 0.38, 0.88);
  add(group, box(0.74, 0.09, 0.08, 0.035), joint, 0, 0.42, -0.86);
  add(group, box(0.32, 0.13, 0.05, 0.02), joint, 0, 0.53, 0.86);
  for (const x of [-0.08, 0.08]) lens(group, 0.05, x, 0.53, 0.9);
  for (const x of [-0.3, 0.3]) { add(group, box(0.13, 0.06, 0.04, 0.02), lamp, x, 0.54, 0.845).castShadow = false; add(group, box(0.15, 0.035, 0.03, 0.012), lit, x, 0.56, -0.855).castShadow = false; }
  for (const s of [-1, 1]) for (const z of [-0.52, 0.52]) {
    motor(group, 0.1, 0.16, s * 0.42, R, z);
    bar(group, steel, [s * 0.4, 0.6, z], [s * 0.5, 0.36, z], 0.026);
    tyre(group, s * 0.62, R, z, R, 0.26, 20);
    add(group, hull([[z - 0.34, 0.56], [z - 0.22, 0.7], [z + 0.22, 0.7], [z + 0.34, 0.56], [z + 0.3, 0.55], [z + 0.2, 0.655], [z - 0.2, 0.655], [z - 0.3, 0.55]], 0.27, 0.012), joint, s * 0.6);
  }
  // The phone, in a sprung holder.
  add(group, box(0.34, 0.1, 0.24, 0.03), joint, 0, 0.87, -0.1);
  const phone = new Group();
  phone.position.set(0, 0.92, -0.1);
  phone.rotation.x = -0.16;
  add(phone, box(0.13, 0.5, 0.06, 0.02), alloy, 0, 0.24, -0.08);
  add(phone, box(0.68, 1.22, 0.09, 0.044), alloy, 0, 0.66);
  add(phone, box(0.62, 1.16, 0.03, 0.014), glass, 0, 0.66, 0.036);
  for (const x of [-0.35, 0.35]) add(phone, box(0.07, 0.24, 0.16, 0.025), joint, x, 0.6);
  add(phone, box(0.4, 0.07, 0.17, 0.025), joint, 0, 0.05);
  add(phone, box(0.13, 0.025, 0.01, 0.005), black, 0, 1.18, 0.052);
  const look = face(phone, 0.46, 0.24, 0, 0.82, -0.005);
  const bars = Array.from({ length: 5 }, (_, i) => { const b = loose(add(phone, box(0.045, 0.2, 0.012, 0.005), i === 2 ? lit : lamp, -0.16 + i * 0.08, 0.42, 0.052)); b.castShadow = false; return b; });
  cable(group, [[0.12, 0.98, -0.02], [0.24, 0.9, 0.08], [0.2, 0.83, 0.2]], 0.014);
  group.add(phone);
  return { group, accent, tick(t) {
    look(t, Math.sin(t * 0.8) * 0.6, 0);
    phone.rotation.z = Math.sin(t * 1.4) * 0.03;
    bars.forEach((b, i) => { b.scale.y = 0.35 + 0.65 * Math.abs(Math.sin(t * 2.6 + i * 1.1 + 0.6)); });
  } };
}

/** TurtleBot 4: a round base with a bumper, four posts, a sensor tower and a shelf. */
function turtle(): Model {
  const { group, accent } = start();
  add(group, rod(0.86, 0.08, 64), rubber, 0, 0.09);
  add(group, rod(0.95, 0.2, 72), cover, 0, 0.24);
  add(group, new TorusGeometry(0.945, 0.035, 12, 96), joint, 0, 0.2).rotation.x = QUARTER;
  add(group, rod(0.955, 0.018, 72), alloy, 0, 0.31);
  add(group, rod(0.88, 0.06, 72), joint, 0, 0.36);
  for (const x of [-0.7, 0.7]) add(group, box(0.12, 0.24, 0.42, 0.04), rubber, x, 0.13);
  // Front sensors, buttons and a ring of light.
  for (const a of [-0.7, -0.35, 0, 0.35, 0.7]) add(group, box(0.13, 0.05, 0.03, 0.012), glass, Math.sin(a) * 0.95, 0.25, Math.cos(a) * 0.95).rotation.y = a;
  add(group, new TorusGeometry(0.15, 0.014, 10, 48), lit, 0, 0.395, 0.62).rotation.x = QUARTER;
  add(group, rod(0.1, 0.02, 32), alloy, 0, 0.395, 0.62);
  // Electronics between the posts.
  add(group, box(0.9, 0.22, 0.6, 0.04), cover, 0, 0.5, -0.26);
  add(group, box(0.5, 0.1, 0.02, 0.008), glass, 0, 0.52, 0.045);
  add(group, box(0.3, 0.018, 0.012, 0.005), lit, 0, 0.52, 0.056).castShadow = false;
  for (const x of [-0.5, 0.5]) for (const z of [-0.5, 0.42]) {
    add(group, rod(0.032, 1.04, 16), alloy, x, 0.9, z);
    for (const y of [0.42, 1.36]) add(group, rod(0.05, 0.05, 16), joint, x, y, z);
  }
  add(group, rod(0.78, 0.06, 64), accent, 0, 1.42);
  add(group, rod(0.795, 0.022, 64), joint, 0, 1.39);
  for (const x of [-0.4, 0, 0.4]) for (const z of [-0.4, 0, 0.4]) add(group, rod(0.028, 0.066, 12), joint, x, 1.42, z);
  // The lidar turns; the stereo camera looks ahead.
  add(group, rod(0.2, 0.05, 36), alloy, 0, 0.64, -0.2);
  const scan = new Group();
  scan.position.set(0, 0.67, -0.2);
  add(scan, rod(0.18, 0.13, 36), black, 0, 0.065);
  add(scan, box(0.13, 0.06, 0.04, 0.01), glass, 0, 0.07, 0.165);
  add(scan, rod(0.15, 0.02, 36), steel, 0, 0.14);
  group.add(scan);
  add(group, box(0.1, 0.16, 0.1, 0.02), joint, 0, 1.52, 0.4);
  const eye = new Group();
  eye.position.set(0, 1.68, 0.42);
  add(eye, box(0.62, 0.17, 0.14, 0.05), cover);
  add(eye, box(0.56, 0.11, 0.03, 0.014), glass, 0, 0, 0.065);
  for (const x of [-0.2, 0.2]) lens(eye, 0.038, x, 0, 0.075);
  lens(eye, 0.05, 0, 0, 0.075);
  group.add(eye);
  cable(group, [[0.1, 1.5, 0.34], [0.34, 1.52, 0.1], [0.46, 1.44, -0.3]], 0.015);
  return { group, accent, tick(t) { scan.rotation.y = t * 5; eye.rotation.y = Math.sin(t * 0.6) * 0.22; } };
}

/** ROSA: software you talk to, drawn as a speech-bubble screen on a small desk arm. */
function bubble(): Model {
  const { group, accent } = start(), body = new Group();
  add(group, rod(0.62, 0.09, 64), cover, 0, 0.05);
  add(group, rod(0.56, 0.03, 64), alloy, 0, 0.105);
  add(group, rod(0.5, 0.03, 64), joint, 0, 0.12);
  const ring = new TorusGeometry(0.42, 0.014, 10, 64);
  add(group, ring, lit, 0, 0.138).rotation.x = QUARTER;
  for (let i = 0; i < 6; i++) add(group, rod(0.022, 0.012, 12), steel, Math.sin(i * 1.047) * 0.3, 0.138, Math.cos(i * 1.047) * 0.3);
  // The arm that holds it up.
  motor(group, 0.11, 0.24, 0, 0.24, -0.08);
  for (const x of [-0.09, 0.09]) bar(group, alloy, [x, 0.24, -0.08], [x, 0.74, -0.34], 0.032);
  motor(group, 0.1, 0.26, 0, 0.74, -0.34);
  bar(group, alloy, [0, 0.74, -0.34], [0, 1.24, -0.18], 0.045);
  cable(group, [[0.14, 0.14, -0.2], [0.2, 0.5, -0.36], [0.12, 0.86, -0.4], [0.04, 1.2, -0.24]], 0.018);
  // The bubble.
  add(body, rod(0.13, 0.12, 28), joint, 0, 0, -0.16).rotation.x = QUARTER;
  add(body, box(1.72, 1.06, 0.16, 0.08), accent, 0, 0, -0.03);
  add(body, box(1.66, 1.0, 0.18, 0.09), cover, 0, 0, 0.01);
  add(body, box(1.52, 0.86, 0.04, 0.02), glass, 0, 0, 0.092);
  const tail = add(body, box(0.3, 0.3, 0.13, 0.03), accent, -0.48, -0.5, -0.02);
  tail.rotation.z = QUARTER / 2;
  const look = face(body, 1.0, 0.36, 0, 0.16, 0.055);
  const bars = Array.from({ length: 15 }, (_, i) => { const b = loose(add(body, box(0.036, 0.3, 0.014, 0.006), Math.abs(i - 7) < 3 ? lit : lamp, (i - 7) * 0.078, -0.22, 0.116)); b.castShadow = false; return b; });
  group.add(body);
  return { group, accent, tick(t) {
    body.position.y = 1.34 + Math.sin(t * 1.2) * 0.025;
    body.rotation.set(-0.06 + Math.sin(t * 0.9) * 0.04, Math.sin(t * 0.6) * 0.16, 0);
    bars.forEach((b, i) => { b.scale.y = 0.12 + (1 - Math.abs(i - 7) / 9) * 0.85 * Math.abs(Math.sin(t * 3 + i * 0.9 + 0.8) * Math.cos(t * 1.1 + i * 0.35)); });
    look(t, Math.sin(t * 0.6) * 0.5, 0);
  } };
}

/** ROS MCP Server: a small server wired to a robot's gripper, with messages running along the cables. */
function bridge(): Model {
  const { group, accent } = start();
  add(group, box(2.1, 0.07, 1.0, 0.03), joint, 0, 0.035);
  for (const z of [-0.46, 0.46]) add(group, box(2.12, 0.05, 0.05, 0.015), alloy, 0, 0.05, z);
  // The server: a frame, five sleds and their lights.
  add(group, box(0.68, 1.24, 0.72, 0.05), cover, -0.62, 0.7);
  for (const x of [-0.95, -0.29]) for (const z of [-0.33, 0.33]) add(group, box(0.05, 1.3, 0.05, 0.012), alloy, x, 0.71, z);
  for (let i = 0; i < 5; i++) {
    const y = 0.24 + i * 0.225;
    add(group, box(0.56, 0.18, 0.05, 0.015), i === 3 ? accent : joint, -0.62, y, 0.355);
    for (let k = 0; k < 6; k++) add(group, block(0.028, 0.1, 0.012), black, -0.82 + k * 0.05, y, 0.382);
    add(group, box(0.09, 0.025, 0.03, 0.01), steel, -0.46, y - 0.03, 0.385);
    add(group, block(0.022, 0.022, 0.012), i % 2 ? lit : lamp, -0.42, y + 0.045, 0.384).castShadow = false;
  }
  add(group, box(0.7, 0.05, 0.74, 0.02), alloy, -0.62, 1.34);
  // The machine at the other end: one joint and a gripper.
  add(group, rod(0.3, 0.12, 48), cover, 0.66, 0.13);
  add(group, rod(0.24, 0.06, 48), alloy, 0.66, 0.21);
  add(group, hull([[-0.2, 0.22], [0.2, 0.22], [0.15, 0.68], [-0.15, 0.68]], 0.34, 0.06), cover, 0.66);
  const wrist = new Group();
  wrist.position.set(0.66, 0.74, 0);
  motor(wrist, 0.19, 0.42, 0, 0, 0);
  add(wrist, rod(0.13, 0.26, 32), alloy, 0, 0.24);
  add(wrist, rod(0.145, 0.05, 32), joint, 0, 0.3);
  add(wrist, box(0.46, 0.17, 0.27, 0.05), accent, 0, 0.44);
  const jaws = [-1, 1].map((s) => {
    const jaw = new Group();
    add(jaw, box(0.07, 0.22, 0.15, 0.02), alloy, 0, 0.62);
    add(jaw, box(0.08, 0.2, 0.17, 0.025), cover, 0, 0.8);
    add(jaw, block(0.025, 0.16, 0.13), rubber, -s * 0.045, 0.8);
    wrist.add(jaw);
    return { jaw, s };
  });
  group.add(wrist);
  // Three cables, and a pulse on each.
  const ways = [-0.2, 0, 0.2].map((z, i) => new CatmullRomCurve3([
    new Vector3(-0.62, 1.36, z), new Vector3(-0.54, 1.6 + i * 0.1, z), new Vector3(-0.02, 1.72 + i * 0.1, z * 0.7),
    new Vector3(0.34, 1.16 + i * 0.06, z * 0.8 - 0.1), new Vector3(0.6, 0.62, z * 0.4 - 0.2),
  ]));
  ways.forEach((w, i) => {
    add(group, new TubeGeometry(w, 48, 0.03, 10), i === 1 ? accent : rubber);
    add(group, rod(0.055, 0.07, 20), steel, -0.62, 1.38, [-0.2, 0, 0.2][i]);
  });
  const beads = ways.flatMap((way, w) => [0, 0.5].map((late) => {
    const mesh = loose(add(group, new CapsuleGeometry(0.046, 0.09, 6, 14), w === 1 ? lamp : lit));
    mesh.castShadow = false;
    return { mesh, way, late: late + w * 0.17, back: w === 2 };
  }));
  const up = new Vector3(0, 1, 0), at = new Vector3();
  return { group, accent, tick(t) {
    for (const b of beads) {
      const k = (t * 0.3 + b.late) % 1, on = b.back ? 1 - k : k;
      b.mesh.position.copy(b.way.getPointAt(on, at));
      b.mesh.quaternion.setFromUnitVectors(up, b.way.getTangentAt(on, at));
      b.mesh.scale.setScalar(Math.min(1, Math.sin(k * Math.PI) * 5) + 0.01);
    }
    wrist.rotation.set(Math.sin(t * 0.8) * 0.22, 0, 0);
    for (const { jaw, s } of jaws) jaw.position.x = s * (0.13 + Math.sin(t * 1.5) * 0.05);
  } };
}

/** OpenHands: a coding agent, drawn as two robot hands typing at a screen. */
function editor(): Model {
  const { group, accent } = start(), pane = new Group();
  add(group, box(2.0, 0.08, 1.7, 0.035), cover, 0, 0.04, 0.12);
  add(group, box(1.94, 0.012, 1.64, 0.004), joint, 0, 0.083, 0.12);
  // The screen, on its stand.
  add(group, box(0.5, 0.04, 0.34, 0.015), alloy, 0, 0.1, -0.42);
  bar(group, alloy, [0, 0.1, -0.5], [0, 0.9, -0.52], 0.05);
  add(pane, box(1.78, 1.12, 0.1, 0.045), cover);
  add(pane, box(1.8, 0.05, 0.105, 0.02), accent, 0, -0.57);
  add(pane, box(1.68, 1.02, 0.02, 0.008), glass, 0, 0, 0.047);
  add(pane, box(1.68, 0.13, 0.016, 0.006), accent, 0, 0.44, 0.054);
  for (let i = 0; i < 3; i++) add(pane, rod(0.024, 0.012, 16), black, -0.74 + i * 0.075, 0.44, 0.064).rotation.x = QUARTER;
  const lines = [[0.7, 0.26, 0], [1.02, 0.14, 1], [0.54, 0.02, 2], [0.84, -0.1, 2], [0.36, -0.22, 1], [0.66, -0.34, 0]].map(([w, y, inset], i) => {
    const line = new Group();
    line.position.set(-0.62 + inset * 0.12, y, 0.062);
    const text = add(line, new CapsuleGeometry(0.022, w, 6, 12), i === 1 || i === 4 ? lit : lamp, w / 2);
    text.rotation.z = QUARTER; text.castShadow = false;
    pane.add(line);
    add(pane, block(0.035, 0.02, 0.006), steel, -0.75, y, 0.058);
    return line;
  });
  pane.position.set(0, 1.12, -0.46);
  pane.rotation.x = -0.08;
  group.add(pane);
  // The keyboard.
  add(group, box(1.24, 0.06, 0.46, 0.025), alloy, 0, 0.12, 0.24);
  for (let row = 0; row < 4; row++) for (let i = 0; i < 12; i++) add(group, box(0.078, 0.035, 0.078, 0.012), row === 1 && i === 11 ? accent : black, -0.523 + i * 0.095, 0.16, 0.1 + row * 0.094);
  // Two hands: a forearm, a palm and five fingers each.
  const hands = [-1, 1].map((s) => {
    const elbow: P = [s * 0.82, 0.3, 0.78], hand = new Group();
    add(group, rod(0.13, 0.2, 32), joint, elbow[0], 0.18, elbow[2]);
    motor(group, 0.12, 0.22, ...elbow);
    hand.position.set(s * 0.34, 0.42, 0.44);
    hand.rotation.set(0.12, s * 0.3, 0);
    add(hand, new SphereGeometry(0.085, 24, 16), joint, 0, 0, 0.14);
    add(hand, box(0.27, 0.085, 0.25, 0.035), cover);
    add(hand, box(0.2, 0.03, 0.17, 0.012), alloy, 0, 0.045, 0.01);
    const fingers = [-0.105, -0.035, 0.035, 0.105].map((x) => {
      const finger = new Group();
      finger.position.set(x, 0.01, -0.13);
      add(finger, new SphereGeometry(0.036, 16, 12), joint);
      add(finger, pill(0.028, 0.16), alloy, 0, 0.015, -0.075).rotation.x = QUARTER;
      add(finger, new SphereGeometry(0.031, 16, 12), joint, 0, 0.02, -0.15);
      bar(finger, cover, [0, 0.02, -0.15], [0, -0.13, -0.2], 0.026);
      add(finger, new SphereGeometry(0.03, 14, 10), rubber, 0, -0.14, -0.203);
      hand.add(finger);
      return finger;
    });
    bar(hand, alloy, [-s * 0.13, 0, 0.03], [-s * 0.2, -0.03, -0.07], 0.028);
    bar(hand, cover, [-s * 0.2, -0.03, -0.07], [-s * 0.17, -0.12, -0.14], 0.025);
    group.add(hand);
    bar(group, alloy, elbow, [s * 0.38, 0.42, 0.58], 0.05);
    bar(group, cover, [s * 0.75, 0.32, 0.745], [s * 0.5, 0.385, 0.635], 0.085);
    return { hand, fingers, s };
  });
  return { group, accent, tick(t) {
    const typed = t ? (t * 0.6) % 7.5 : 7.5;
    lines.forEach((l, i) => l.scale.set(Math.min(Math.max(typed - i, 0.02), 1), 1, 1));
    for (const { hand, fingers, s } of hands) {
      hand.position.x = s * 0.34 + Math.sin(t * 1.7 + s) * 0.03;
      fingers.forEach((f, i) => { f.rotation.x = Math.max(0, Math.sin(t * 9 + i * 2.1 + s * 1.3)) * 0.34 - 0.1; });
    }
  } };
}

const ready = (make: () => Model) => () => { const model = make(); compact(model.group); return model; };
export const MODELS: Record<string, () => Model> = {
  so101: ready(arm), osr: ready(rover), crazyflie: ready(quad), openbot: ready(phoneCar),
  turtlebot4: ready(turtle), rosa: ready(bubble), rosmcp: ready(bridge), openhands: ready(editor),
};
