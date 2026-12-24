import {
  Color, DirectionalLight, Mesh, type MeshStandardMaterial, NeutralToneMapping, PCFShadowMap, PerspectiveCamera,
  PlaneGeometry, PMREMGenerator, Points, BufferGeometry, Float32BufferAttribute, Scene, ShaderMaterial,
  ShadowMaterial, Vector2, Vector3, WebGLRenderer,
} from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { createRobots, type Robot } from "./robots";

export const ORANGE = new Color(0xff5a1f);
export const PAGE = new Color(0xf3f3f1);
const PAINT = new Color(0xf5561d);
const SHELL = new Color(0xf4f4f4);

/** Blend a part between white shell (0) and orange (1). */
export function paint(material: MeshStandardMaterial, amount: number) {
  material.color.lerpColors(SHELL, PAINT, amount);
  material.envMapIntensity = 1 - amount * 0.45;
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
export function createStage(host: HTMLElement, frame: (stage: Stage, t: number, dt: number) => void, options = { robots: true }): Stage {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const phone = window.matchMedia("(max-width: 820px)").matches;
  const canvas = document.createElement("canvas");
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  canvas.setAttribute("aria-hidden", "true");
  host.prepend(canvas);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, phone ? 1.5 : 1.75));
  renderer.toneMapping = NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  scene.background = PAGE;
  scene.environmentIntensity = 0.62;
  const pmrem = new PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const env = pmrem.fromScene(room, 0.04);
  scene.environment = env.texture;
  room.dispose();
  pmrem.dispose();

  const camera = new PerspectiveCamera(32, 1, 0.1, 80);
  const sun = new DirectionalLight(0xffffff, 1.9);
  sun.position.set(-5, 10, 7);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(phone ? 1024 : 2048);
  sun.shadow.radius = 5;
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

  const robots = options.robots ? createRobots() : [];
  for (const r of robots) scene.add(r.group);

  const size = { w: 1, h: 1 };
  const look = new Vector2(), pointer = new Vector2();
  const spot = new Vector3();
  let raf = 0, last = 0, clock = 0, onScreen = false;

  function render(dt: number) {
    look.x = ease(look.x, pointer.x, 6, dt);
    look.y = ease(look.y, pointer.y, 6, dt);
    for (const r of robots) r.tick(clock, look.x, look.y);
    frame(stage, clock, dt);
    renderer.render(scene, camera);
  }
  function loop(now: number) {
    raf = requestAnimationFrame(loop);
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    clock += dt;
    render(dt);
  }
  function update() {
    const run = onScreen && !document.hidden && !still;
    if (run && !raf) { last = performance.now(); raf = requestAnimationFrame(loop); }
    if (!run && raf) { cancelAnimationFrame(raf); raf = 0; }
  }
  const onPointer = (e: PointerEvent) =>
    pointer.set((e.clientX / window.innerWidth) * 2 - 1, 1 - (e.clientY / window.innerHeight) * 2);

  const resizer = new ResizeObserver(() => {
    size.w = host.clientWidth || 1;
    size.h = host.clientHeight || 1;
    renderer.setSize(size.w, size.h, false);
    camera.aspect = size.w / size.h;
    camera.updateProjectionMatrix();
    floor.uniforms.uScale.value = (size.h * renderer.getPixelRatio()) / (2 * Math.tan((camera.fov * Math.PI) / 360));
    render(still ? 10 : 0);
  });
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
    },
  };

  resizer.observe(host);
  watcher.observe(host);
  document.addEventListener("visibilitychange", update);
  if (!still) window.addEventListener("pointermove", onPointer, { passive: true });
  return stage;
}
