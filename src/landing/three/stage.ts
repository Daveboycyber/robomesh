import {
  Color, DirectionalLight, Mesh, type MeshStandardMaterial, NeutralToneMapping, PCFShadowMap, PerspectiveCamera,
  PlaneGeometry, PMREMGenerator, Points, BufferGeometry, Float32BufferAttribute, Scene, ShaderMaterial,
  ShadowMaterial, Vector2, Vector3, WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { createRobots } from "./fleet";
import type { Robot } from "./robots";

export const ORANGE = new Color(0xff5a1f);
export const PAGE = new Color(0xf3eee1);
const PAINT = new Color(0xf5561d);
const SHELL = new Color(0xf4f4f4);

/** Blend a part between bare (0) and orange (1). Bare is a white shell, unless the material says otherwise. */
export function paint(material: MeshStandardMaterial, amount: number) {
  const bare = material.userData.bare as { color: Color; metalness: number; envMapIntensity: number } | undefined;
  material.color.lerpColors(bare?.color ?? SHELL, PAINT, amount);
  if (bare) material.metalness = bare.metalness * (1 - amount);
  material.envMapIntensity = (bare?.envMapIntensity ?? 1) * (1 - amount) + 0.55 * amount;
  // Tone mapping would wash the orange out to pink.
  const mapped = amount < 0.5;
  if (material.toneMapped !== mapped) { material.toneMapped = mapped; material.needsUpdate = true; }
}

/** Frame-rate independent easing towards a target. */
export const ease = (from: number, to: number, speed: number, dt: number) => to + (from - to) * Math.exp(-speed * dt);

export interface Stage {
  scene: Scene;
  camera: PerspectiveCamera;
  robots: Robot[];
  floor: ReturnType<typeof dots>;
  size: { w: number; h: number };
  /** Pointer over the page, -1 to 1, eased. */
  look: Vector2;
  still: boolean;
  /** Set a robot's accent between white (0) and orange (1). */
  heat(robot: Robot, amount: number): void;
  paint: typeof paint;
  /** Pixel position of a point in the world. */
  toScreen(point: Vector3): { x: number; y: number };
  /** Redraw, needed only when nothing moves by itself. */
  draw(): void;
  dispose(): void;
}

/** The floor: a field of dots that a call for bids ripples across. */
function dots() {
  const at: number[] = [], step = 0.46;
  for (let x = -32; x <= 32; x++) for (let z = -30; z <= 24; z++) at.push(x * step, 0.004, z * step);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(at, 3));
  const material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uInk: { value: new Color(0x0a0a0a) }, uHot: { value: ORANGE }, uOrigin: { value: new Vector3() },
      uRadius: { value: 0 }, uRipple: { value: 0 }, uScale: { value: 1 },
    },
    vertexShader: `
      uniform vec3 uOrigin; uniform float uRadius, uRipple, uScale;
      varying float vHot, vFade;
      void main() {
        float d = distance(position.xz, uOrigin.xz);
        vHot = uRipple * exp(-pow((d - uRadius) * 1.5, 2.0)) * smoothstep(15.0, 5.0, d);
        vFade = smoothstep(14.0, 4.0, length(position.xz));
        vec4 view = modelViewMatrix * vec4(position + vec3(0.0, vHot * 0.22, 0.0), 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = uScale * (0.045 + vHot * 0.11) / -view.z;
      }`,
    fragmentShader: `
      uniform vec3 uInk, uHot; varying float vHot, vFade;
      void main() {
        float edge = smoothstep(0.5, 0.36, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(mix(uInk, uHot, clamp(vHot * 1.6, 0.0, 1.0)), edge * max(vFade * 0.38, vHot));
        #include <colorspace_fragment>
      }`,
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  return { points, uniforms: material.uniforms };
}

/**
 * A canvas with light, a floor and, unless told otherwise, the robots. `frame` runs every frame while the canvas is on screen.
 * Throws when WebGL is not available.
 */
export function createStage(host: HTMLElement, frame: (stage: Stage, t: number, dt: number) => void, options: { robots: boolean | (() => Robot[]) } = { robots: true }): Stage {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const phone = window.matchMedia("(max-width: 820px)").matches;
  const canvas = document.createElement("canvas");
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  canvas.setAttribute("aria-hidden", "true");
  host.prepend(canvas);
  // As sharp as the screen can show. An ordinary monitor gets half as much again, which cleans up the
  // edges. `pace` lowers this only on a device that cannot keep up.
  const sharpest = window.devicePixelRatio < 1.5 ? 1.5 : Math.min(window.devicePixelRatio, phone ? 2.25 : 2);
  renderer.setPixelRatio(sharpest);
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;
  // Shadows are redrawn on some frames only; see render.
  renderer.shadowMap.autoUpdate = false;

  const scene = new Scene();
  scene.background = PAGE;
  scene.environmentIntensity = 0.62;
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  // Soft reflections do not need a sharp room. A small one is ready several times sooner.
  const env = pmrem.fromScene(room, 0.04, 0.1, 100, { size: phone ? 64 : 128 });
  scene.environment = env.texture;
  room.dispose();
  pmrem.dispose();

  const camera = new PerspectiveCamera(32, 1, 0.1, 80);
  const sun = new DirectionalLight(0xffffff, 1.9);
  sun.position.set(-5, 10, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(2048);
  sun.shadow.radius = 3;
  sun.shadow.normalBias = 0.03;
  Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 34 });
  scene.add(sun);

  const shadow = new ShadowMaterial({ opacity: 0.2 });
  const ground = new Mesh(new PlaneGeometry(60, 60), shadow);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  const floor = dots();
  scene.add(floor.points);

  const robots = typeof options.robots === "function" ? options.robots() : options.robots ? createRobots() : [];
  for (const r of robots) scene.add(r.group);

  const size = { w: 1, h: 1 };
  const look = new Vector2(), pointer = new Vector2();
  const spot = new Vector3();
  let raf = 0, last = 0, clock = 0, onScreen = false;
  let ready = false, gone = false, frames = 0, level = 0, slow = 0, counted = 0;

  function render(dt: number) {
    if (!ready) return;
    if (still || frames++ % (phone || level ? 3 : 2) === 0) renderer.shadowMap.needsUpdate = true;
    look.x = ease(look.x, pointer.x, 6, dt);
    look.y = ease(look.y, pointer.y, 6, dt);
    for (const r of robots) r.tick(clock, look.x, look.y);
    frame(stage, clock, dt);
    renderer.render(scene, camera);
  }
  function loop(now: number) {
    raf = requestAnimationFrame(loop);
    if (level === 3 && now - last < 30) return;
    // A frame can carry a time from before `last` when the page is busy. Easing backwards blows everything up.
    const real = Math.max(0, now - last) / 1000, dt = Math.min(real, 0.1);
    last = now;
    clock += dt;
    render(dt);
    pace(real);
  }
  /**
   * Look at the speed now and then, and ask for less when the device cannot keep up: fewer pixels, then
   * no shadows, then half the frames. Never below one pixel for each point on the screen, so it stays
   * clear, and never back up, so the picture does not flicker between two.
   */
  function pace(real: number) {
    if (real > 0.5) return; // back from another tab
    slow += real;
    // Judge the first frames early: a slow phone should not have to wait for forty of them.
    if (++counted < (level ? 40 : 20)) return;
    const fps = counted / slow;
    slow = counted = 0;
    if (level >= 3 || fps > (level === 2 ? 18 : 38)) return;
    level++;
    if (level === 1) renderer.setPixelRatio(Math.max(1, sharpest * 0.65));
    if (level === 2) { renderer.setPixelRatio(1); sun.castShadow = false; }
    if (level < 3) fit();
  }
  function update() {
    const run = ready && onScreen && !document.hidden && !still;
    if (run && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
    if (!run && raf) { cancelAnimationFrame(raf); raf = 0; }
  }
  const onPointer = (e: PointerEvent) =>
    pointer.set((e.clientX / window.innerWidth) * 2 - 1, 1 - (e.clientY / window.innerHeight) * 2);

  function fit() {
    size.w = host.clientWidth || 1;
    size.h = host.clientHeight || 1;
    renderer.setSize(size.w, size.h, false);
    camera.aspect = size.w / size.h;
    camera.updateProjectionMatrix();
    floor.uniforms.uScale.value = (size.h * renderer.getPixelRatio()) / (2 * Math.tan((camera.fov * Math.PI) / 360));
    render(still ? 10 : 0);
  }
  const resizer = new ResizeObserver(fit);
  const watcher = new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; update(); }, { rootMargin: "80px" });

  const stage: Stage = {
    scene, camera, robots, floor, size, look, still,
    paint,
    heat: (robot, amount) => paint(robot.accent, amount),
    toScreen(point) {
      spot.copy(point).project(camera);
      return { x: ((spot.x + 1) / 2) * size.w, y: ((1 - spot.y) / 2) * size.h };
    },
    // A long step, so everything that eases arrives at once.
    draw: () => render(10),
    dispose() {
      gone = true;
      cancelAnimationFrame(raf);
      resizer.disconnect();
      watcher.disconnect();
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("pointermove", onPointer);
      scene.traverse((o) => { if (o instanceof Mesh || o instanceof Points) o.geometry.dispose(); });
      for (const r of robots) r.accent.dispose();
      env.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      canvas.remove();
      host.classList.remove("drawn");
    },
  };

  // Let the graphics card prepare in the background, so the page can scroll meanwhile. The still
  // picture behind the canvas stays until the first real frame is drawn.
  setTimeout(() => {
    if (gone) return;
    fit();
    void renderer.compileAsync(scene, camera).catch(() => undefined).then(() => {
      if (gone) return;
      ready = true;
      render(still ? 10 : 0);
      host.classList.add("drawn");
      update();
    });
  });
  resizer.observe(host);
  watcher.observe(host);
  document.addEventListener("visibilitychange", update);
  if (!still) window.addEventListener("pointermove", onPointer, { passive: true });
  return stage;
}
