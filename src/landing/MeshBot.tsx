import { useEffect, useRef } from "react";
import { seedAgents } from "@/data/seed";
import { Machine } from "@/brand/Machines";

/*
 * The RoboMesh mark as a live robot. Its leg is an arm that reaches for nearby machines and
 * ties them into a mesh. It follows the pointer; left alone, it builds the mesh by itself.
 * Everything moves by writing SVG attributes in one animation frame, outside React.
 */

type Vec = { x: number; y: number };
type Link = { a: number; b: number; bend: Vec; v: Vec; fade: number; loose: boolean };
type Packet = { link: Link; t: number; speed: number };
type Spark = Vec & { vx: number; vy: number; life: number };

// Where each machine stands, as a share of the stage.
const SPOTS: Vec[] = [
  { x: 0.16, y: 0.3 }, { x: 0.82, y: 0.26 }, { x: 0.88, y: 0.66 }, { x: 0.55, y: 0.93 }, { x: 0.14, y: 0.78 },
];
const N = SPOTS.length;
const LINKS = N * 2, PACKETS = 18, SPARKS = 36;
const IDLE_MS = 2200, PARTY_MS = 3000;

// The mark, in logo units, measured from the foot of the R.
const TOP = { x: -13, y: -33 }, B1 = { x: 4, y: -33 }, B2 = { x: 13, y: -24 };
const B3 = { x: 4, y: -15 }, STEM = { x: -13, y: -15 }, HIP = { x: 0, y: -15 }, FOOT = { x: -13, y: 0 };
const HAND = { x: 13, y: 0 };

const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y);
const f = (n: number) => n.toFixed(1);

export function MeshBot() {
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    const svg = svgRef.current!;
    const area = svg.closest("section")!;
    const all = <T extends SVGElement>(sel: string) => [...svg.querySelectorAll<T>(sel)];
    const one = <T extends SVGElement>(sel: string) => svg.querySelector<T>(sel)!;
    const el = {
      bots: all<SVGGElement>(".mb-bot"), links: all<SVGPathElement>(".mb-link"),
      packets: all<SVGCircleElement>(".mb-packet"), sparks: all<SVGCircleElement>(".mb-spark"),
      thread: one<SVGPathElement>(".mb-thread"), body: one<SVGPathElement>(".mb-body"),
      arm: one<SVGPathElement>(".mb-arm"), elbow: one<SVGCircleElement>(".mb-elbow"),
      hand: one<SVGGElement>(".mb-hand"), eyes: all<SVGGElement>(".mb-eye"), wave: one<SVGCircleElement>(".mb-wave"),
    };
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let w = 0, h = 0, unit = 5, botScale = 1;
    let base: Vec = { x: 0, y: 0 };
    const bots = SPOTS.map(() => ({ x: 0, y: 0, vx: 0, vy: 0, hop: 0, vh: 0, home: { x: 0, y: 0 } }));
    const hand = { x: 0, y: 0, vx: 0, vy: 0 };
    const lean = { x: 0, y: 0, vx: 0, vy: 0 };
    let links: Link[] = [], packets: Packet[] = [], sparks: Spark[] = [];
    let chain: number[] = [];
    let pointer: Vec | null = null, pointerAt = -Infinity;
    let waitUntil = 0, partyUntil = 0, blinkAt = 1500;
    let wave: (Vec & { r: number }) | null = null;
    let raf = 0, last = 0, started = false;

    const grip = (i: number): Vec => ({ x: bots[i].x, y: bots[i].y - (24 + bots[i].hop) * botScale });
    const rest = (): Vec => ({ x: base.x + HAND.x * unit, y: base.y + HAND.y * unit });

    function resize() {
      w = svg.clientWidth; h = svg.clientHeight;
      unit = Math.min(w / 125, h / 88);
      botScale = Math.min(1.15, Math.max(0.6, w / 640));
      base = { x: w * 0.5, y: h * 0.5 + 17 * unit };
      bots.forEach((b, i) => {
        b.home = { x: SPOTS[i].x * w, y: SPOTS[i].y * h };
        if (!started || still) { b.x = b.home.x; b.y = b.home.y; }
      });
      if (!started) Object.assign(hand, rest());
      started = true;
      if (still) drawStill(); else draw(performance.now());
    }

    function burst(at: Vec, count: number, power: number) {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2, s = power * (0.4 + Math.random() * 0.6);
        sparks.push({ x: at.x, y: at.y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: 1 });
      }
      sparks = sparks.slice(-SPARKS);
    }

    function tie(a: number, b: number) {
      const link: Link = {
        a, b, fade: 1, loose: false, bend: { x: 0, y: 26 },
        v: { x: (Math.random() - 0.5) * 1400, y: (Math.random() - 0.5) * 1400 },
      };
      links = [...links, link].slice(-LINKS);
      packets.push({ link, t: 0, speed: 1.5 });
    }

    function grab(i: number, now: number) {
      const prev = chain[chain.length - 1];
      chain.push(i);
      bots[i].vh = 330;
      burst(grip(i), 9, 300);
      if (prev !== undefined) tie(prev, i);
      waitUntil = now + 260;
      if (chain.length === N) {
        tie(i, chain[0]);
        partyUntil = now + PARTY_MS;
        lean.vy -= 420;
        burst({ x: base.x, y: base.y - 18 * unit }, 20, 620);
      }
    }

    function release() {
      links.forEach((l) => { l.loose = true; });
      chain = [];
    }

    /** A press sends a shockwave through the mesh. */
    function shock(at: Vec) {
      wave = { ...at, r: 8 };
      burst(at, 14, 480);
      bots.forEach((b) => {
        const d = Math.max(40, dist(b, at)), push = Math.min(1500, 150000 / d);
        b.vx += ((b.x - at.x) / d) * push; b.vy += ((b.y - at.y) / d) * push; b.vh += 180;
      });
      links.forEach((l) => {
        l.v.x += (Math.random() - 0.5) * 2600; l.v.y += (Math.random() - 0.5) * 2600;
        packets.push({ link: l, t: 0, speed: 2 });
      });
      lean.vx += at.x > base.x ? -340 : 340;
    }

    /** Next machine to tie: the nearest one to the hand that is still loose. */
    function nextLoose() {
      let best = -1, bestD = Infinity;
      for (let i = 0; i < N; i++) {
        if (chain.includes(i)) continue;
        const d = dist(chain.length ? grip(i) : { x: Math.random() * w, y: Math.random() * h }, hand);
        if (d < bestD) { best = i; bestD = d; }
      }
      return best;
    }
    let aim = -1;

    function step(now: number, dt: number) {
      const party = now < partyUntil;
      if (partyUntil && !party) { partyUntil = 0; release(); waitUntil = now + 900; }

      const led = pointer !== null && now - pointerAt < IDLE_MS;
      let target = rest();
      if (party) {
        const a = now / 150;
        target = { x: base.x + Math.cos(a) * unit * 27, y: base.y - unit * 20 + Math.sin(a) * unit * 23 };
      } else if (led) {
        target = { x: Math.min(w - 16, Math.max(16, pointer!.x)), y: Math.min(h - 16, Math.max(16, pointer!.y)) };
      } else if (now > waitUntil) {
        if (aim < 0 || chain.includes(aim)) aim = nextLoose();
        if (aim >= 0) target = grip(aim);
      } else if (chain.length) {
        target = grip(chain[chain.length - 1]);
      }

      const stiff = led || party ? 190 : 75, drag = led || party ? 17 : 11;
      hand.vx += ((target.x - hand.x) * stiff - hand.vx * drag) * dt;
      hand.vy += ((target.y - hand.y) * stiff - hand.vy * drag) * dt;
      hand.x += hand.vx * dt; hand.y += hand.vy * dt;

      if (!party) {
        for (let i = 0; i < N; i++) {
          if (!chain.includes(i) && now > waitUntil && dist(hand, grip(i)) < 34 * botScale) { grab(i, now); break; }
        }
      }

      // The body leans after the hand and springs back.
      const lx = (hand.x - base.x) * 0.1, ly = Math.max(-12, Math.min(8, (hand.y - base.y) * 0.04));
      lean.vx += ((lx - lean.x) * 130 - lean.vx * 9) * dt; lean.x += lean.vx * dt;
      lean.vy += ((ly - lean.y) * 130 - lean.vy * 9) * dt; lean.y += lean.vy * dt;

      bots.forEach((b, i) => {
        const float = Math.sin(now / 900 + i * 1.7) * 5;
        b.vx += ((b.home.x - b.x) * 42 - b.vx * 5) * dt; b.x += b.vx * dt;
        b.vy += ((b.home.y + float - b.y) * 42 - b.vy * 5) * dt; b.y += b.vy * dt;
        b.vh -= 1150 * dt; b.hop += b.vh * dt;
        if (b.hop <= 0) { b.hop = 0; b.vh = party && Math.random() < 0.12 ? 260 + Math.random() * 160 : 0; }
      });

      links = links.filter((l) => l.fade > 0);
      links.forEach((l) => {
        if (l.loose) { l.v.y += 900 * dt; l.fade -= dt * 1.5; }
        else {
          l.v.x += (-l.bend.x * 320 - l.v.x * 5) * dt;
          l.v.y += (-l.bend.y * 320 - l.v.y * 5) * dt;
        }
        l.bend.x += l.v.x * dt; l.bend.y += l.v.y * dt;
      });
      const live = links.filter((l) => !l.loose);
      if (live.length && Math.random() < dt * (party ? 12 : 1.4)) {
        packets.push({ link: live[Math.floor(Math.random() * live.length)], t: 0, speed: party ? 2 : 0.9 });
      }
      packets.forEach((p) => { p.t += p.speed * dt; });
      packets = packets.filter((p) => p.t < 1 && !p.link.loose).slice(-PACKETS);
      sparks.forEach((s) => { s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 700 * dt; s.life -= dt * 1.7; });
      sparks = sparks.filter((s) => s.life > 0);
      if (wave) { wave.r += 950 * dt; if (wave.r > 420) wave = null; }
      if (now > blinkAt + 140) blinkAt = now + 1600 + Math.random() * 2600;
    }

    const control = (l: Link): Vec => {
      const a = grip(l.a), b = grip(l.b);
      return { x: (a.x + b.x) / 2 + l.bend.x, y: (a.y + b.y) / 2 + l.bend.y };
    };

    function draw(now: number) {
      // Lean grows with height, so the foot stays planted.
      const at = (p: Vec): Vec => {
        const k = -p.y / 33;
        return { x: base.x + p.x * unit + lean.x * k, y: base.y + p.y * unit + lean.y * k };
      };
      const c = (p: Vec) => `${f(at(p).x)} ${f(at(p).y)}`;
      el.body.setAttribute("d", `M${c(FOOT)}L${c(TOP)}L${c(B1)}L${c(B2)}L${c(B3)}L${c(STEM)}`);

      const hip = at(HIP), d = Math.max(1, dist(hip, hand));
      const reach = Math.max(21 * unit, d * 1.02) / 2;
      const up = Math.sqrt(Math.max(0, reach * reach - (d / 2) ** 2));
      const side = hand.x < hip.x ? -1 : 1;
      const elbow = {
        x: (hip.x + hand.x) / 2 + (side * up * (hand.y - hip.y)) / d,
        y: (hip.y + hand.y) / 2 - (side * up * (hand.x - hip.x)) / d,
      };
      el.arm.setAttribute("d", `M${f(hip.x)} ${f(hip.y)}L${f(elbow.x)} ${f(elbow.y)}L${f(hand.x)} ${f(hand.y)}`);
      [el.body, el.arm].forEach((p) => p.setAttribute("stroke-width", f(7 * unit)));
      el.elbow.setAttribute("cx", f(elbow.x)); el.elbow.setAttribute("cy", f(elbow.y));
      el.elbow.setAttribute("r", f(1.5 * unit));
      const speed = Math.min(0.28, Math.hypot(hand.vx, hand.vy) / 5200);
      const turn = (Math.atan2(hand.vy, hand.vx) * 180) / Math.PI;
      el.hand.setAttribute("transform",
        `translate(${f(hand.x)} ${f(hand.y)}) rotate(${f(turn)}) scale(${(unit * (1 + speed)).toFixed(3)} ${(unit * (1 - speed)).toFixed(3)})`);

      const shut = now > blinkAt && now < blinkAt + 140 ? 0.12 : 1;
      [TOP, HIP].forEach((p, i) => {
        const e = at(p), dd = Math.max(1, dist(e, hand));
        el.eyes[i].setAttribute("transform", `translate(${f(e.x)} ${f(e.y)}) scale(${unit.toFixed(3)})`);
        const [white, pupil] = el.eyes[i].querySelectorAll("ellipse");
        white.setAttribute("ry", (4 * shut).toFixed(2));
        pupil.setAttribute("ry", (2 * shut).toFixed(2));
        pupil.setAttribute("cx", (((hand.x - e.x) / dd) * 1.7).toFixed(2));
        pupil.setAttribute("cy", (((hand.y - e.y) / dd) * 1.7 * shut).toFixed(2));
      });

      bots.forEach((b, i) => {
        const tilt = Math.max(-16, Math.min(16, b.vx * 0.03));
        el.bots[i].setAttribute("transform",
          `translate(${f(b.x)} ${f(b.y - b.hop * botScale)}) rotate(${f(tilt)}) scale(${botScale.toFixed(3)})`);
        el.bots[i].classList.toggle("tied", chain.includes(i));
      });
      el.links.forEach((path, i) => {
        const l = links[i];
        if (!l) { path.setAttribute("opacity", "0"); return; }
        const a = grip(l.a), b = grip(l.b), m = control(l);
        path.setAttribute("d", `M${f(a.x)} ${f(a.y)}Q${f(m.x + l.bend.x)} ${f(m.y + l.bend.y)} ${f(b.x)} ${f(b.y)}`);
        path.setAttribute("opacity", Math.max(0, l.fade).toFixed(2));
      });
      const tail = chain.length && now > 0 && !partyUntil && !still ? grip(chain[chain.length - 1]) : null;
      el.thread.setAttribute("d", tail
        ? `M${f(tail.x)} ${f(tail.y)}Q${f((tail.x + hand.x) / 2)} ${f((tail.y + hand.y) / 2 + 34)} ${f(hand.x)} ${f(hand.y)}`
        : "");
      el.packets.forEach((dot, i) => {
        const p = packets[i];
        if (!p) { dot.setAttribute("opacity", "0"); return; }
        const a = grip(p.link.a), b = grip(p.link.b), m = control(p.link), t = p.t, u = 1 - t;
        const mx = m.x + p.link.bend.x, my = m.y + p.link.bend.y;
        dot.setAttribute("cx", f(u * u * a.x + 2 * u * t * mx + t * t * b.x));
        dot.setAttribute("cy", f(u * u * a.y + 2 * u * t * my + t * t * b.y));
        dot.setAttribute("opacity", "1");
      });
      el.sparks.forEach((dot, i) => {
        const s = sparks[i];
        dot.setAttribute("opacity", s ? "1" : "0");
        if (!s) return;
        dot.setAttribute("cx", f(s.x)); dot.setAttribute("cy", f(s.y)); dot.setAttribute("r", f(5 * s.life));
      });
      el.wave.setAttribute("opacity", wave ? (1 - wave.r / 420).toFixed(2) : "0");
      if (wave) {
        el.wave.setAttribute("cx", f(wave.x)); el.wave.setAttribute("cy", f(wave.y)); el.wave.setAttribute("r", f(wave.r));
      }
    }

    /** Reduced motion: the finished mesh, standing still. */
    function drawStill() {
      Object.assign(hand, rest());
      chain = SPOTS.map((_, i) => i);
      links = chain.map((a) => ({ a, b: (a + 1) % N, bend: { x: 0, y: 0 }, v: { x: 0, y: 0 }, fade: 1, loose: false }));
      draw(0);
    }

    function frame(now: number) {
      // Small fixed steps keep the springs stable when frames are slow.
      let left = Math.min(0.05, (now - last) / 1000);
      last = now;
      while (left > 0) { const dt = Math.min(left, 1 / 120); step(now, dt); left -= dt; }
      draw(now);
      raf = requestAnimationFrame(frame);
    }
    const stop = () => { cancelAnimationFrame(raf); raf = 0; };

    const local = (e: PointerEvent): Vec => {
      const r = svg.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const onMove = (e: PointerEvent) => { pointer = local(e); pointerAt = performance.now(); };
    const onDown = (e: PointerEvent) => {
      onMove(e);
      if (!(e.target as Element).closest("a")) shock(local(e));
    };
    const onLeave = () => { pointer = null; };

    const sized = new ResizeObserver(resize);
    sized.observe(svg);
    // Runs only while the section is on screen.
    const seen = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !raf) { last = performance.now(); raf = requestAnimationFrame(frame); }
      else if (!entry.isIntersecting) stop();
    });
    if (!still) {
      seen.observe(svg);
      area.addEventListener("pointermove", onMove);
      area.addEventListener("pointerdown", onDown);
      area.addEventListener("pointerleave", onLeave);
    }
    return () => {
      stop(); sized.disconnect(); seen.disconnect();
      area.removeEventListener("pointermove", onMove);
      area.removeEventListener("pointerdown", onDown);
      area.removeEventListener("pointerleave", onLeave);
    };
  }, []);

  const many = (n: number) => Array.from({ length: n }, (_, i) => i);
  return (
    <svg ref={svgRef} className="meshbot" aria-hidden="true">
      <circle className="mb-wave" opacity="0" />
      {many(LINKS).map((i) => <path key={i} className="mb-link" opacity="0" />)}
      <path className="mb-thread" />
      {seedAgents.slice(0, N).map((a) => <g key={a.id} className="mb-bot"><Machine agent={a} /></g>)}
      {many(PACKETS).map((i) => <circle key={i} className="mb-packet" r="6" opacity="0" />)}
      <path className="mb-body" />
      <path className="mb-arm" />
      <circle className="mb-elbow" />
      {[0, 1].map((i) => (
        <g key={i} className="mb-eye">
          <circle r="7" />
          <ellipse className="mb-white" rx="4" ry="4" />
          <ellipse className="mb-pupil" rx="2" ry="2" />
        </g>
      ))}
      <g className="mb-hand"><circle r="7" /></g>
      {many(SPARKS).map((i) => <circle key={i} className="mb-spark" opacity="0" />)}
    </svg>
  );
}
