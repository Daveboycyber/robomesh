import { CapsuleGeometry, CylinderGeometry, Group, MeshStandardMaterial, SphereGeometry, TorusGeometry, type Object3D } from "three";
import { add, black, box, compact, face, glass, lamp, loose, newAccent, rod, rubber, steel, wheel, white } from "./robots";

/*
 * Simple likenesses of the open machines on the landing page, in the same parts as our own robots.
 * They are drawings of the kind of machine, not copies of anyone's model or logo. They face +z.
 */
export interface Model { group: Group; accent: MeshStandardMaterial; tick(t: number): void }

const start = () => ({ group: new Group(), accent: newAccent() });
const joint = (parent: Object3D, r: number, w: number) => {
  add(parent, rod(r, w), black).rotation.z = Math.PI / 2;
  add(parent, rod(r * 0.5, w + 0.03), white).rotation.z = Math.PI / 2;
};

/** SO-101: a small arm clamped to a desk board. */
function arm(): Model {
  const { group, accent } = start();
  add(group, box(1.5, 0.1, 1.2, 0.04), white, 0, 0.05);
  add(group, box(0.52, 0.34, 0.56, 0.07), black, 0, 0.27, -0.2);
  const turn = new Group();
  turn.position.set(0, 0.44, -0.2);
  add(turn, rod(0.23, 0.14), accent, 0, 0.07);
  const upper = new Group();
  upper.position.y = 0.26;
  joint(upper, 0.17, 0.42);
  for (const x of [-0.13, 0.13]) add(upper, box(0.07, 0.86, 0.17, 0.03), accent, x, 0.45);
  const lower = new Group();
  lower.position.y = 0.88;
  joint(lower, 0.15, 0.4);
  for (const x of [-0.1, 0.1]) add(lower, box(0.06, 0.78, 0.15, 0.03), accent, x, 0.42);
  const hand = new Group();
  hand.position.y = 0.84;
  joint(hand, 0.12, 0.32);
  add(hand, box(0.26, 0.2, 0.2, 0.05), black, 0, 0.16);
  add(hand, box(0.07, 0.36, 0.14, 0.03), accent, -0.09, 0.4);
  const jaw = loose(add(hand, box(0.07, 0.36, 0.14, 0.03), white, 0.09, 0.4));
  lower.add(hand); upper.add(lower); turn.add(upper); group.add(turn);
  return { group, accent, tick(t) {
    turn.rotation.y = Math.sin(t * 0.6) * 0.45;
    upper.rotation.x = -0.45 + Math.sin(t * 0.8) * 0.1;
    lower.rotation.x = 1.55 + Math.sin(t * 0.8 + 1) * 0.16;
    hand.rotation.x = 0.7;
    jaw.position.x = 0.12 + Math.sin(t * 1.6) * 0.04;
  } };
}

/** Open Source Rover: six wheels on rocker arms, with a camera mast. */
function rover(): Model {
  const { group, accent } = start();
  add(group, box(0.92, 0.34, 1.3, 0.06), accent, 0, 0.78);
  add(group, box(0.8, 0.05, 1.16, 0.02), black, 0, 0.97);
  for (const x of [-1, 1]) {
    for (const z of [-0.78, 0, 0.78]) wheel(group, x * 0.78, z, 0.25, 0.24);
    const front = add(group, box(0.08, 0.09, 0.98, 0.03), steel, x * 0.58, 0.56, 0.36);
    front.rotation.x = 0.5;
    const back = add(group, box(0.08, 0.09, 0.98, 0.03), steel, x * 0.58, 0.5, -0.4);
    back.rotation.x = -0.36;
  }
  add(group, rod(0.04, 0.86, 16), white, -0.24, 1.42, 0.4);
  const head = new Group();
  head.position.set(-0.24, 1.92, 0.4);
  add(head, box(0.56, 0.24, 0.24, 0.06), white);
  const look = face(head, 0.46, 0.17, 0, 0, 0.09);
  group.add(head);
  add(group, new CylinderGeometry(0.24, 0.08, 0.1, 32), white, 0.24, 1.1, -0.34);
  return { group, accent, tick(t) { head.rotation.y = Math.sin(t * 0.7) * 0.6; look(t, 0, 0); } };
}

/** Crazyflie: a bare circuit board with four small motors. */
function quad(): Model {
  const { group, accent } = start(), body = new Group();
  add(body, box(0.62, 0.05, 0.62, 0.02), black).rotation.y = Math.PI / 4;
  add(body, box(0.34, 0.15, 0.5, 0.04), accent, 0, 0.11);
  const blades: Group[] = [];
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const beam = add(body, box(0.12, 0.04, 0.72, 0.015), black, x * 0.4, 0, z * 0.4);
    beam.rotation.y = x * z * (Math.PI / 4);
    add(body, rod(0.085, 0.26, 24), white, x * 0.64, 0.05, z * 0.64);
    add(body, rod(0.03, 0.3, 12), black, x * 0.64, -0.2, z * 0.64);
    const spin = new Group();
    spin.position.set(x * 0.64, 0.21, z * 0.64);
    add(spin, box(0.78, 0.014, 0.09, 0.006), steel);
    blades.push(spin);
    body.add(spin);
  }
  group.add(body);
  return { group, accent, tick(t) {
    body.position.y = 1.15 + Math.sin(t * 1.6) * 0.08;
    body.rotation.set(0.12 + Math.sin(t) * 0.05, 0, Math.cos(t * 1.2) * 0.06);
    blades.forEach((b, i) => { b.rotation.y = t * (i % 2 ? 30 : -30); });
  } };
}

/** OpenBot: a small car that carries a phone as its brain. */
function phoneCar(): Model {
  const { group, accent } = start();
  add(group, box(0.92, 0.2, 1.42, 0.08), black, 0, 0.36);
  add(group, box(0.86, 0.26, 1.3, 0.11), accent, 0, 0.55);
  for (const x of [-0.56, 0.56]) for (const z of [-0.46, 0.46]) wheel(group, x, z, 0.28, 0.2);
  add(group, box(0.5, 0.12, 0.2, 0.04), black, 0, 0.72, -0.06);
  const phone = new Group();
  phone.position.set(0, 1.25, -0.06);
  phone.rotation.x = -0.16;
  add(phone, box(0.62, 1.12, 0.09, 0.045), white);
  add(phone, box(0.54, 1.02, 0.02, 0.01), glass, 0, 0, 0.045);
  const look = face(phone, 0.42, 0.2, 0, 0.12, 0);
  group.add(phone);
  for (const x of [-0.28, 0.28]) add(group, new SphereGeometry(0.055, 18, 12), lamp, x, 0.55, 0.65);
  return { group, accent, tick(t) { look(t, Math.sin(t * 0.8) * 0.6, 0); phone.rotation.z = Math.sin(t * 1.4) * 0.025; } };
}

/** TurtleBot 4: a round base, four posts and a shelf with a spinning scanner. */
function turtle(): Model {
  const { group, accent } = start();
  add(group, rod(0.9, 0.12, 64), rubber, 0, 0.1);
  add(group, rod(0.93, 0.24, 64), white, 0, 0.28);
  add(group, rod(0.76, 0.03, 64), black, 0, 0.41);
  for (const x of [-0.44, 0.44]) for (const z of [-0.44, 0.44]) add(group, rod(0.035, 0.96, 14), black, x, 0.88, z);
  add(group, box(1.16, 0.08, 1.16, 0.035), accent, 0, 1.38);
  const scan = new Group();
  scan.position.set(0, 0.5, 0.05);
  add(scan, rod(0.2, 0.16, 36), black, 0, 0.08);
  add(scan, box(0.12, 0.07, 0.03, 0.01), lamp, 0, 0.09, 0.19);
  group.add(scan);
  add(group, box(0.5, 0.17, 0.14, 0.05), white, 0, 1.52, 0.42);
  const look = face(group, 0.42, 0.13, 0, 1.52, 0.44);
  return { group, accent, tick(t) { scan.rotation.y = t * 5; look(t, 0, 0); } };
}

/** ROSA: software you talk to, drawn as a speech bubble with a face. */
function bubble(): Model {
  const { group, accent } = start(), body = new Group();
  add(body, box(1.66, 1.08, 0.44, 0.2), accent);
  const tail = add(body, box(0.36, 0.36, 0.3, 0.05), accent, -0.36, -0.56);
  tail.rotation.z = Math.PI / 4;
  const look = face(body, 1.2, 0.5, 0, 0.04, 0.2);
  group.add(body);
  const dots = [-1, 0, 1].map((i) => loose(add(group, new SphereGeometry(0.09, 22, 16), black, 0.3 + i * 0.26, 0.24, 0.2)));
  return { group, accent, tick(t) {
    body.position.y = 1.3 + Math.sin(t * 1.2) * 0.05;
    dots.forEach((d, i) => { d.position.y = 0.2 + Math.max(0, Math.sin(t * 3.4 - i * 0.7)) * 0.14; });
    look(t, Math.sin(t * 0.6) * 0.5, 0);
  } };
}

/** ROS MCP Server: a bridge, with messages crossing between a model and a machine. */
function bridge(): Model {
  const { group, accent } = start();
  for (const x of [-0.82, 0.82]) {
    add(group, box(0.52, 0.94, 0.72, 0.1), x < 0 ? white : black, x, 0.47);
    add(group, box(0.3, 0.05, 0.02, 0.01), x < 0 ? black : lamp, x, 0.62, 0.36);
    add(group, box(0.3, 0.05, 0.02, 0.01), x < 0 ? black : lamp, x, 0.48, 0.36);
  }
  const arch = add(group, new TorusGeometry(0.82, 0.13, 20, 60, Math.PI), accent, 0, 0.9);
  arch.castShadow = true;
  const beads = [0, 1, 2].map((i) => loose(add(group, new SphereGeometry(0.15, 24, 18), i % 2 ? white : black)));
  return { group, accent, tick(t) {
    beads.forEach((b, i) => {
      const at = ((t * 0.22 + i / 3) % 1) * Math.PI;
      b.position.set(-Math.cos(at) * 0.82, 0.9 + Math.sin(at) * 0.82, 0);
      b.scale.setScalar(Math.min(1, Math.sin(at) * 4) * 1.15 + 0.01);
    });
  } };
}

/** OpenHands: a coding agent, drawn as a window that types. */
function editor(): Model {
  const { group, accent } = start(), pane = new Group();
  add(pane, box(1.7, 1.24, 0.16, 0.08), white);
  add(pane, box(1.7, 0.24, 0.18, 0.08), accent, 0, 0.5);
  add(pane, box(1.52, 0.86, 0.03, 0.01), glass, 0, -0.09, 0.08);
  for (let i = 0; i < 3; i++) add(pane, new SphereGeometry(0.045, 16, 12), black, -0.7 + i * 0.14, 0.5, 0.09);
  const lines = [[0.7, 0.2], [1.06, 0.02], [0.5, -0.16], [0.86, -0.34]].map(([w, y], i) => {
    const line = new Group();
    line.position.set(-0.64 + (i % 2) * 0.14, y, 0.105);
    const bar = add(line, new CapsuleGeometry(0.035, w, 6, 14), i === 1 ? steel : lamp, w / 2);
    bar.rotation.z = Math.PI / 2;
    bar.castShadow = false;
    pane.add(line);
    return line;
  });
  pane.rotation.x = -0.1;
  group.add(pane);
  add(group, box(1.5, 0.09, 0.52, 0.04), black, 0, 0.1, 0.3);
  const keys = Array.from({ length: 10 }, (_, i) => loose(add(group, box(0.2, 0.06, 0.15, 0.025), white, -0.54 + (i % 5) * 0.27, 0.17, 0.2 + Math.floor(i / 5) * 0.2)));
  return { group, accent, tick(t) {
    pane.position.y = 1.18 + Math.sin(t * 1.1) * 0.04;
    const typed = t ? (t * 0.55) % 5 : 5;
    lines.forEach((l, i) => l.scale.set(Math.min(Math.max(typed - i, 0.02), 1), 1, 1));
    keys.forEach((k, i) => { k.position.y = Math.sin(t * 13 + i * 2.6) > 0.9 ? 0.14 : 0.17; });
  } };
}

const ready = (make: () => Model) => () => { const model = make(); compact(model.group); return model; };
export const MODELS: Record<string, () => Model> = {
  so101: ready(arm), osr: ready(rover), crazyflie: ready(quad), openbot: ready(phoneCar),
  turtlebot4: ready(turtle), rosa: ready(bubble), rosmcp: ready(bridge), openhands: ready(editor),
};
