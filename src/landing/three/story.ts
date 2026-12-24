import {
  CircleGeometry, Color, Mesh, MeshBasicMaterial, QuadraticBezierCurve3, ShaderMaterial, TubeGeometry, Vector3,
} from "three";
import type { RobotId } from "./robots";
import { createStage, ease, ORANGE, type Stage } from "./stage";

/** Camera for each chapter: hero, post, bid, negotiate, award, settle. */
const SHOTS: { from: [number, number, number]; to: [number, number, number] }[] = [
  { from: [1.2, 2.4, 19], to: [0.5, 1.9, 0] },
  { from: [1.6, 3.6, 11.8], to: [0.3, 2.3, -1.9] },
  { from: [3.4, 4.8, 13.6], to: [0.1, 1.5, 0] },
  { from: [-3.6, 3.2, 13], to: [0.5, 1.6, 0] },
  { from: [5.4, 1.7, 8.2], to: [2.5, 0.95, 1.6] },
  { from: [6.4, 7.6, 12.6], to: [1.2, 1.35, 0] },
];
export const CHAPTERS = SHOTS.length;
/** The job is awarded from this chapter on. */
const DEAL_FROM = 4;

const PLACES: Record<RobotId, [x: number, z: number, turn: number]> = {
  harbor: [0, -1.9, 0], atlas: [-2.3, 1.5, 0.35], kite: [2.6, 2.1, -0.3], forge: [-3.7, -3.4, 0.4], nimbus: [3.7, -1.9, -0.45],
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
  const reach = { atlas: 0, kite: 0 };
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
    const tall = size.w / size.h < 1;
    const back = tall ? Math.min(2.1, 0.62 + 0.62 * (size.h / size.w)) : Math.max(1, 1.5 / (size.w / size.h));
    position.sub(target).multiplyScalar(back).add(target);
    camera.position.copy(position);
    camera.position.x += stage.look.x * 0.5;
    camera.position.y += stage.look.y * 0.25;
    camera.lookAt(target);
    const first = 1 - Math.min(at, 1);
    const x = tall ? 0 : -0.22 + first * 0.1, y = tall ? 0.1 - first * 0.31 : -0.04 - first * 0.1;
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
    robots.find((r) => r.id === "atlas")!.group.position.x = PLACES.atlas[0] - won * 3.4;

    for (const r of robots) {
      // Orange follows the job: from the crane that posts it to the courier that wins it.
      stage.heat(r, r.id === "harbor" ? 1 - won : r.id === "kite" ? won : 0);
      const tag = tags[r.id];
      if (!tag) continue;
      const p = stage.toScreen(tagAt.set(r.group.position.x, r.top, r.group.position.z));
      const half = tag.offsetWidth / 2 + 10;
      const px = Math.min(Math.max(p.x, half), size.w - half);
      tag.style.transform = `translate(${px.toFixed(1)}px, ${Math.max(p.y, 126).toFixed(1)}px) translate(-50%, -100%)`;
    }
  }

  const stage = createStage(host, frame);
  for (const r of stage.robots) {
    const [x, z, turn] = PLACES[r.id];
    r.group.position.set(x, 0, z);
    r.group.rotation.y = turn;
  }
  stage.scene.add(pool, links.atlas, links.kite);

  return {
    seek(next) {
      goal = next;
      if (stage.still) stage.draw();
    },
    dispose() {
      for (const m of [pool, links.atlas, links.kite]) m.material.dispose();
      stage.dispose();
    },
  };
}
