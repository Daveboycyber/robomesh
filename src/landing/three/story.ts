import {
  CircleGeometry, Color, Mesh, MeshBasicMaterial, QuadraticBezierCurve3, ShaderMaterial, TubeGeometry, Vector3,
} from "three";
import { createFleet } from "./fleet";
import type { HeroId, RobotId } from "./robots";
import { createStage, ease, ORANGE, type Stage } from "./stage";
import { createSmoke } from "./smoke";

/** Camera for each chapter: hero, post, bid, negotiate, award, settle. */
const SHOTS: { from: [number, number, number]; to: [number, number, number] }[] = [
  { from: [1.9, 1.25, 18.4], to: [0.5, 2.0, 0] },
  { from: [0.9, 3.6, 12.6], to: [-0.4, 2.1, -1.9] },
  { from: [3.4, 4.8, 13.6], to: [0.1, 1.5, 0] },
  { from: [-3.6, 3.2, 13], to: [0.5, 1.6, 0] },
  { from: [5.4, 1.7, 8.2], to: [2.5, 0.95, 1.6] },
  { from: [6.4, 7.6, 12.6], to: [1.2, 1.35, 0] },
];
export const CHAPTERS = SHOTS.length;
/** The job is awarded from this chapter on. */
const DEAL_FROM = 4;

const PLACES: Record<HeroId, [x: number, z: number, turn: number]> = {
  harbor: [0, -1.9, 0], atlas: [-2.3, 1.5, 0.35], kite: [2.6, 2.1, -0.3], forge: [4.7, -3.5, -0.5], nimbus: [3.7, -1.9, -0.45],
};

/** A dashed offer that becomes a solid orange line once it is awarded. */
export function link(to: Vector3, from = new Vector3(0.2, 1.9, -1.4), arch = 1.5) {
  const mid = from.clone().lerp(to, 0.5).setY(Math.max(from.y, to.y) + arch);
  const material = new ShaderMaterial({
    transparent: true,
    uniforms: { uReach: { value: 0 }, uDeal: { value: 0 }, uTime: { value: 0 }, uInk: { value: new Color(0x0a0a0a) }, uHot: { value: ORANGE } },
    vertexShader: "varying float vAt; void main() { vAt = uv.x; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `
      uniform float uReach, uDeal, uTime; uniform vec3 uInk, uHot; varying float vAt;
      void main() {
        if (vAt > uReach) discard;
        float dash = step(0.45, fract(vAt * 20.0 + uTime * 0.9));
        if (uDeal < 0.5 && dash < 0.5) discard;
        float coin = smoothstep(0.86, 1.0, fract(vAt * 3.0 - uTime * 0.7));
        gl_FragColor = vec4(mix(uInk, mix(uHot, uInk, coin), uDeal), 1.0);
        #include <colorspace_fragment>
      }`,
  });
  return new Mesh(new TubeGeometry(new QuadraticBezierCurve3(from, mid, to), 80, 0.028, 10), material);
}

export interface Story {
  /** Scroll position in chapters, 0 to CHAPTERS - 1. */
  seek(at: number): void;
  dispose(): void;
}

export function createStory(host: HTMLElement, tags: Partial<Record<RobotId, HTMLElement | null>>): Story {
  let goal = 0, at = 0, won = 0, spread = 0;
  // The show the robots put on until the visitor scrolls: laps for the drone, a run for the dog.
  let show = 0, lap = 0.4, run = 2.9, flip = 1, rest = 0;
  const reach = { atlas: 0, kite: 0 };
  const fleet = createFleet();
  const [, atlas, kite, , nimbus] = fleet;
  const smoke = createSmoke();
  const spot = new Vector3();
  /** Turn towards a heading the shorter way round. */
  const steerTo = (now: number, want: number, speed: number, dt: number) => now + Math.atan2(Math.sin(want - now), Math.cos(want - now)) * (1 - Math.exp(-speed * dt));

  function perform(chapter: number, still: boolean, t: number, dt: number) {
    show = ease(show, chapter === 0 && !still && t > 0.5 ? 1 : 0, chapter === 0 ? 1.6 : 3.5, dt);
    if (still) return;
    for (const r of fleet) r.moves.power = show;

    // Nimbus: round the truck, low in front and high behind, with a roll every other lap.
    const fly = nimbus.moves;
    lap += dt * (0.95 + 0.25 * Math.sin(lap)) * show;
    const [nx, nz, nturn] = PLACES.nimbus;
    spot.set(1.5 + Math.sin(lap) * 4, 1.75 - Math.cos(lap) * 0.55 + Math.sin(lap * 2) * 0.35, -1 + Math.cos(lap) * 4.7);
    nimbus.group.position.lerpVectors(a.set(nx, 0, nz), spot, show);
    const heading = Math.atan2(Math.cos(lap) * 4, -Math.sin(lap) * 4.7);
    nimbus.group.rotation.y = steerTo(nimbus.group.rotation.y, show > 0.3 ? heading : nturn, show > 0.3 ? 7 : 3, dt);
    const turn = (lap / (Math.PI * 2)) % 2, spin = Math.min(Math.max((turn - 1.02) / 0.17, 0), 1);
    fly.bank = show * (-0.55 + spin * spin * (3 - 2 * spin) * Math.PI * 2);
    fly.pitch = show * 0.24;

    // Kite-3 runs an oval, and stops for a backflip: once a lap, and to celebrate when it wins the job.
    const dog = kite.moves, [kx, kz, kturn] = PLACES.kite;
    const won4 = chapter === DEAL_FROM && Math.abs(at - DEAL_FROM) < 0.5;
    flip = Math.min(flip + dt / 1.25, 1);
    rest = Math.max(rest - dt, 0);
    if (won4 && flip === 1 && rest === 0) { flip = 0; rest = 3.4; }
    const pace = 0.95 + 0.3 * Math.sin(run * 2);
    const lapsBefore = Math.floor((run - 5.6) / (Math.PI * 2));
    run += dt * pace * show;
    if (show > 0.8 && Math.floor((run - 5.6) / (Math.PI * 2)) > lapsBefore) flip = 0;
    spot.set(3.2 + Math.sin(run) * 2, 0, 2.75 + Math.cos(run) * 1.45);
    kite.group.position.lerpVectors(a.set(kx, 0, kz), spot, show);
    const course = Math.atan2(Math.cos(run) * 2, -Math.sin(run) * 1.45);
    kite.group.rotation.y = steerTo(kite.group.rotation.y, show > 0.3 ? course : kturn, show > 0.3 ? 9 : 4, dt);
    dog.flip = flip === 1 ? 0 : flip;
    dog.stride += dt * pace * 1.05 * show;
    dog.bank = show * -0.13 * pace;
    dog.pitch = show * 0.03 * Math.sin(dog.stride * Math.PI * 4);
    // Dust where it runs, and a burst where it lands.
    const landing = flip > 0.74 && flip < 0.8;
    if (show > 0.4 || landing) {
      const way = kite.group.rotation.y;
      smoke.puff(kite.group.position.x - Math.sin(way) * 0.8, 0.06, kite.group.position.z - Math.cos(way) * 0.8, landing ? 1.1 : 0.35, landing ? 0.34 : 0.2, 0.8, dt * (landing ? 190 : 13 * pace));
    }
    smoke.tick(dt);
  }

  const position = new Vector3(), target = new Vector3(), a = new Vector3(), tagAt = new Vector3();

  const links = { atlas: link(new Vector3(-2.3, 2.3, 0.9)), kite: link(new Vector3(2.6, 1.25, 2.1)) };
  // A pool of orange that spreads under the winner. It lies below the shadows.
  const pool = new Mesh(new CircleGeometry(1, 96), new MeshBasicMaterial({ color: ORANGE, toneMapped: false }));
  pool.rotation.x = -Math.PI / 2;
  pool.position.set(2.6, -0.01, 2.1);

  function frame(stage: Stage, t: number, dt: number) {
    const { camera, size, robots, floor } = stage;
    at = ease(at, goal, 7, dt);
    const chapter = Math.round(at);

    // Hold each shot for a moment, then move on.
    const i = Math.min(Math.floor(at), CHAPTERS - 2);
    const raw = Math.min(Math.max((at - i - 0.18) / 0.64, 0), 1);
    const k = raw * raw * (3 - 2 * raw);
    position.set(...SHOTS[i].from).lerp(a.set(...SHOTS[i + 1].from), k);
    target.set(...SHOTS[i].to).lerp(a.set(...SHOTS[i + 1].to), k);

    // Leave room for the words: beside them on a wide screen, above or below them on a tall one.
    const tall = size.w / size.h < 1, phone = tall && size.w < 600, first = 1 - Math.min(at, 1);
    const back = tall ? Math.min(2.1, 0.62 + 0.62 * (size.h / size.w)) * (phone && size.h < 760 ? 1 + first * 0.26 : 1) : Math.max(1, 1.5 / (size.w / size.h));
    position.sub(target).multiplyScalar(back).add(target);
    camera.position.copy(position);
    camera.position.x += stage.look.x * 0.5;
    camera.position.y += stage.look.y * 0.25;
    perform(chapter, stage.still, t, dt);
    // The camera drifts a little, so the scene never stands still.
    camera.position.x += Math.sin(t * 0.22) * 1.1 * show;
    camera.position.y += Math.sin(t * 0.31) * 0.12 * show;
    camera.lookAt(target);
    // On a phone the robots open standing just above the chapter names, clear of the words.
    const low = phone ? Math.min(Math.max(0.18 - 85 / size.h, 0), 0.1) : 0;
    const x = tall ? 0 : -0.22 + first * 0.082, y = tall ? 0.1 - first * (0.31 + low) : -0.04 - first * 0.1;
    camera.setViewOffset(size.w, size.h, x * size.w, y * size.h, size.w, size.h);

    camera.updateMatrixWorld();

    won = ease(won, chapter >= DEAL_FROM ? 1 : 0, 4, dt);
    spread = ease(spread, chapter === DEAL_FROM ? 2 : chapter > DEAL_FROM ? 3.4 : 0, 4, dt);
    pool.scale.setScalar(Math.max(spread, 0.001));
    pool.visible = spread > 0.01;

    floor.uniforms.uRipple.value = ease(floor.uniforms.uRipple.value, chapter === 1 || chapter === 2 ? 1 : chapter === 0 ? 0.7 : 0, 4, dt);
    floor.uniforms.uRadius.value = (t * 3.2) % 15;
    floor.uniforms.uOrigin.value.set(0, 0, -1.9);

    for (const id of ["atlas", "kite"] as const) {
      const live = id === "kite" ? chapter >= 2 : chapter === 2 || chapter === 3;
      reach[id] = ease(reach[id], live ? 1 : 0, 4, dt);
      const u = links[id].material.uniforms;
      u.uReach.value = reach[id];
      u.uTime.value = t;
      u.uDeal.value = id === "kite" ? won : 0;
      links[id].visible = reach[id] > 0.01;
    }

    // The robot that lost makes way.
    atlas.group.position.x = PLACES.atlas[0] - won * 3.4;

    for (const r of robots) {
      // Orange follows the job: from the truck that posts it to the courier that wins it.
      stage.heat(r, r.id === "harbor" ? 1 - won : r.id === "kite" ? won : 0);
      const tag = tags[r.id];
      if (!tag) continue;
      const p = stage.toScreen(tagAt.set(r.group.position.x, r.top, r.group.position.z));
      const half = tag.offsetWidth / 2 + 10;
      const px = Math.min(Math.max(p.x, half), size.w - half);
      tag.style.transform = `translate(${px.toFixed(1)}px, ${Math.max(p.y, 126).toFixed(1)}px) translate(-50%, -100%)`;
    }
  }

  const stage = createStage(host, frame, { robots: () => fleet });
  for (const r of stage.robots) {
    const [x, z, turn] = PLACES[r.id as HeroId];
    r.group.position.set(x, 0, z);
    r.group.rotation.y = turn;
  }
  stage.scene.add(pool, links.atlas, links.kite, smoke.points);

  return {
    seek(next) {
      goal = next;
      if (stage.still) stage.draw();
    },
    dispose() {
      for (const m of [pool, links.atlas, links.kite]) m.material.dispose();
      smoke.dispose();
      stage.dispose();
    },
  };
}
