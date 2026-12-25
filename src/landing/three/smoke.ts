import { BufferGeometry, Color, Float32BufferAttribute, NormalBlending, Points, ShaderMaterial } from "three";

const MOST = 260;

/** Dust, tyre smoke and vapour: soft discs that rise, spread and fade. The oldest is reused first. */
export function createSmoke() {
  const geometry = new BufferGeometry();
  const at = new Float32BufferAttribute(new Float32Array(MOST * 3), 3);
  // Size, and how solid it is.
  const look = new Float32BufferAttribute(new Float32Array(MOST * 2), 2);
  geometry.setAttribute("position", at);
  geometry.setAttribute("aLook", look);
  const material = new ShaderMaterial({
    transparent: true, depthWrite: false, blending: NormalBlending,
    uniforms: { uColor: { value: new Color(0xa79f8d) }, uHeight: { value: 900 } },
    vertexShader: `
      attribute vec2 aLook; uniform float uHeight; varying float vSolid;
      void main() {
        vSolid = aLook.y;
        vec4 view = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * view;
        gl_PointSize = aLook.x * uHeight * projectionMatrix[1][1] * 0.5 / -view.z;
      }`,
    fragmentShader: `
      uniform vec3 uColor; varying float vSolid;
      void main() {
        float soft = smoothstep(0.5, 0.05, length(gl_PointCoord - 0.5));
        if (soft * vSolid < 0.004) discard;
        gl_FragColor = vec4(uColor, soft * vSolid);
        #include <colorspace_fragment>
      }`,
  });
  const points = new Points(geometry, material);
  points.frustumCulled = false;
  points.onBeforeRender = (renderer) => { material.uniforms.uHeight.value = renderer.domElement.height; };
  const bits = Array.from({ length: MOST }, () => ({ age: 1, life: 1, size: 0, vx: 0, vy: 0, vz: 0 }));
  let next = 0, owed = 0;

  return {
    points,
    /** Let out `amount` puffs, which may be less than one: the rest is carried over. */
    puff(x: number, y: number, z: number, spread: number, size: number, life: number, amount: number) {
      for (owed += amount; owed >= 1; owed--) {
        const side = () => (Math.random() - 0.5) * 2 * spread;
        Object.assign(bits[next], { age: 0, life: life * (0.7 + Math.random() * 0.6), size: size * (0.7 + Math.random() * 0.7), vx: side(), vy: 0.15 + Math.random() * 0.55 * spread, vz: side() });
        at.setXYZ(next, x, y, z);
        next = (next + 1) % MOST;
      }
    },
    tick(dt: number) {
      bits.forEach((b, i) => {
        if (b.age >= b.life) { look.setXY(i, 0, 0); return; }
        b.age += dt;
        const k = Math.min(b.age / b.life, 1);
        at.setXYZ(i, at.getX(i) + b.vx * dt, at.getY(i) + b.vy * dt, at.getZ(i) + b.vz * dt);
        look.setXY(i, b.size * (1 + k * 2.6), 0.42 * (1 - k) ** 1.5);
      });
      at.needsUpdate = look.needsUpdate = true;
    },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}
