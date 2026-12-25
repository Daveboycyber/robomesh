import { Loud } from "@/brand/Loud";
import { useEffect, useRef, useState } from "react";

const STEPS = [
  { name: "Confirm", text: "The agent signs a report of what it did. Until then the task cannot be paid.", icon: <><path d="M12 5h17l9 9v29H12z" /><path className="cut" d="M18 27l6 6 11-12" /></> },
  { name: "Lock", text: "You press Settle, and the server fixes the awarded amount and signs it.", icon: <><path className="line" d="M15 23v-7a9 9 0 0 1 18 0v7" /><rect x="9" y="21" width="30" height="23" rx="5" /><path className="cut" d="M24 29v7" /></> },
  { name: "Pay", text: "Pi Browser opens the Pi payment sheet with that amount. You approve it in your own wallet.", icon: <><rect x="4" y="12" width="40" height="28" rx="6" /><path className="cut" d="M4 21h40" /><circle className="hole" cx="34" cy="31" r="4" /></> },
  { name: "Check", text: "The server looks the payment up with Pi. If the amount, memo or signature differs, it is refused.", icon: <><circle cx="21" cy="21" r="16" /><path className="line" d="M33 33l10 10" /><path className="cut" d="M14 21l5 5 9-10" /></> },
  { name: "Hold", text: "Once Pi confirms, RoboMesh holds the Pi. Accept the work and the owner is paid. Dispute it to ask for a refund.", icon: <><circle cx="24" cy="24" r="20" /><circle className="hole" cx="24" cy="24" r="12" /><circle cx="24" cy="24" r="7" /></> },
];

/** A floor of dots that a coin rolls over. It sinks under the coin and springs back behind it. */
function useFloor(step: number) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const cards = useRef<HTMLOListElement>(null);
  const aim = useRef(step);
  const redraw = useRef(() => {});

  useEffect(() => {
    aim.current = step;
    redraw.current();
  }, [step]);

  useEffect(() => {
    const el = canvas.current!, pen = el.getContext("2d")!;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, coin = -1, raf = 0, last = 0;

    // The card grows while the coin moves, so read where it is now.
    const target = () => {
      const card = cards.current!.children[aim.current].getBoundingClientRect(), box = el.getBoundingClientRect();
      return card.width > box.width * 0.7 ? box.width * (0.14 + aim.current * 0.18) : card.left + card.width / 2 - box.left;
    };

    function draw() {
      pen.clearRect(0, 0, w, h);
      const middle = w / 2, rows = 17, r = Math.min(34, w * 0.07), rest = 0.42;
      const spot = (across: number, depth: number) => {
        // depth: 0 at the far edge, 1 at the near edge
        const wide = 0.62 + depth * 0.62;
        return { x: middle + across * middle * 1.15 * wide, y: h * (0.16 + 0.8 * depth ** 1.35) };
      };
      const lane = spot(0, rest).y, held = aim.current === STEPS.length - 1;
      const cols = Math.round(Math.max(26, w / 26));
      for (let j = 0; j < rows; j++) {
        const depth = j / (rows - 1);
        for (let i = 0; i <= cols; i++) {
          const p = spot((i / cols) * 2 - 1, depth);
          const dx = (p.x - coin) / (r * 2.7), dy = (p.y - lane) / (r * 1.35);
          const near = Math.exp(-(dx * dx + dy * dy));
          pen.fillStyle = near > 0.2 ? "#ff5a1f" : "#0a0a0a";
          pen.globalAlpha = Math.min(1, (0.1 + depth * 0.32 + near * 0.8) * Math.min(1, (1 - Math.abs(p.x / middle - 1)) * 5));
          pen.beginPath();
          pen.arc(p.x, p.y + near * r * 0.95, 1 + depth * 1.3 + near * 1.5, 0, 7);
          pen.fill();
        }
      }
      pen.globalAlpha = 1;
      const y = lane - r * 0.35;
      pen.fillStyle = held ? "#ff5a1f" : "#0a0a0a";
      pen.beginPath();
      pen.arc(coin, y, r, 0, 7);
      pen.fill();
      // A notch on the rim shows the coin rolling, while the amount stays upright.
      const turn = coin / r;
      pen.strokeStyle = held ? "#0a0a0a" : "#ff5a1f";
      pen.lineWidth = 3;
      pen.lineCap = "round";
      for (const at of [0, 2.094, 4.189]) {
        pen.beginPath();
        pen.arc(coin, y, r * 0.84, turn + at, turn + at + 0.9);
        pen.stroke();
      }
      pen.fillStyle = held ? "#0a0a0a" : "#fff";
      pen.font = `700 ${r * 0.52}px Poppins, sans-serif`;
      pen.textAlign = "center";
      pen.textBaseline = "middle";
      pen.fillText("0.82", coin, y + 1);
    }
    function frame(now: number) {
      raf = requestAnimationFrame(frame);
      const dt = Math.min((now - last) / 1000, 0.1), goal = target();
      last = now;
      if (Math.abs(goal - coin) < 0.05) return;
      coin = goal + (coin - goal) * Math.exp(-4.5 * dt);
      draw();
    }
    const settle = () => { coin = target(); draw(); };
    const sizes = new ResizeObserver(() => {
      const ratio = Math.min(window.devicePixelRatio, 2);
      w = el.clientWidth; h = el.clientHeight;
      el.width = w * ratio; el.height = h * ratio;
      pen.setTransform(ratio, 0, 0, ratio, 0, 0);
      settle();
    });
    const watch = new IntersectionObserver(([entry]) => {
      cancelAnimationFrame(raf);
      if (entry.isIntersecting && !still) { last = performance.now(); raf = requestAnimationFrame(frame); }
    });
    if (still) redraw.current = settle;
    sizes.observe(el);
    watch.observe(el);
    void document.fonts.ready.then(() => { if (w) draw(); });
    return () => { cancelAnimationFrame(raf); sizes.disconnect(); watch.disconnect(); redraw.current = () => {}; };
  }, []);

  return { canvas, cards };
}

export function Settle() {
  const [step, setStep] = useState(0);
  const [held, setHeld] = useState(false);
  const [seen, setSeen] = useState(false);
  const section = useRef<HTMLDivElement>(null);
  const { canvas, cards } = useFloor(step);

  useEffect(() => {
    const watch = new IntersectionObserver(([entry]) => setSeen(entry.isIntersecting), { threshold: 0.35 });
    watch.observe(section.current!);
    return () => watch.disconnect();
  }, []);
  useEffect(() => {
    if (held || !seen || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(() => setStep((s) => (s + 1) % STEPS.length), 3600);
    return () => window.clearTimeout(timer);
  }, [step, held, seen]);

  return (
    <div className="settling" ref={section}>
      <div className="settle-head">
        <h2><Loud>{"Settle *exactly* what was awarded"}</Loud></h2>
        <p>You authorize each payment in your own Pi wallet, inside Pi Browser. While wallet approval is pending, the app simulates this step and no Pi moves.</p>
      </div>
      <ol ref={cards} onPointerEnter={() => setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
        {STEPS.map(({ name, text, icon }, i) => (
          <li key={name} className={`${i === step ? "on" : ""}${i < step ? " done" : ""}`}>
            <button type="button" aria-expanded={i === step} onClick={() => setStep(i)} onPointerEnter={(e) => { if (e.pointerType === "mouse") setStep(i); }}>
              <svg width="56" height="56" viewBox="0 0 48 48" aria-hidden="true">{icon}</svg>
              <strong>{name}</strong>
            </button>
            <p hidden={i !== step}>{text}</p>
          </li>
        ))}
      </ol>
      <canvas ref={canvas} aria-hidden="true" />
    </div>
  );
}
