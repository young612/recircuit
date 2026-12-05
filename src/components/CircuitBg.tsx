import { useEffect, useRef } from "react";

/*
  A living circuit board behind the page: faint traces with vias, copper pulses running along them,
  and a spotlight that lights the board up around the cursor.
*/

type Pt = [number, number];
const G = 28; // grid step in CSS px
const DIRS: Pt[] = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];

function makeTraces(w: number, h: number) {
  const cols = Math.ceil(w / G) + 2, rows = Math.ceil(h / G) + 2;
  const used = new Set<string>();
  const traces: Pt[][] = [];
  const n = Math.round((w * h) / 16000);
  for (let t = 0; t < n; t++) {
    let x = Math.floor(Math.random() * cols), y = Math.floor(Math.random() * rows);
    if (used.has(`${x},${y}`)) continue;
    let d = Math.floor(Math.random() * 4) * 2; // start orthogonal
    const pts: Pt[] = [[x * G, y * G]];
    const len = 4 + Math.floor(Math.random() * 16);
    for (let i = 0; i < len; i++) {
      if (Math.random() < 0.22) d = (d + (Math.random() < 0.5 ? 1 : 7)) % 8; // 45° bend
      const nx = x + DIRS[d][0], ny = y + DIRS[d][1];
      if (nx < 0 || ny < 0 || nx > cols || ny > rows || used.has(`${nx},${ny}`)) break;
      used.add(`${nx},${ny}`);
      x = nx; y = ny;
      pts.push([x * G, y * G]);
    }
    if (pts.length > 3) traces.push(pts);
  }
  return traces;
}

function lengths(p: Pt[]) {
  const L = [0];
  for (let i = 1; i < p.length; i++) L.push(L[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
  return L;
}

function at(p: Pt[], L: number[], d: number): Pt {
  let i = 1;
  while (i < L.length - 1 && L[i] < d) i++;
  const t = Math.max(0, Math.min(1, (d - L[i - 1]) / (L[i] - L[i - 1] || 1)));
  return [p[i - 1][0] + (p[i][0] - p[i - 1][0]) * t, p[i - 1][1] + (p[i][1] - p[i - 1][1]) * t];
}

export function CircuitBg({ className = "" }: { className?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current!;
    const ctx = cv.getContext("2d")!;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0, h = 0, dpr = 1, raf = 0;
    let traces: Pt[][] = [], lens: number[][] = [];
    let dim: HTMLCanvasElement, lit: HTMLCanvasElement;
    const mouse = { x: -999, y: -999, tx: -999, ty: -999 };
    type Pulse = { t: number; d: number; v: number };
    let pulses: Pulse[] = [];

    const layer = (stroke: string, via: string) => {
      const c = document.createElement("canvas");
      c.width = w * dpr; c.height = h * dpr;
      const g = c.getContext("2d")!;
      g.scale(dpr, dpr);
      g.lineWidth = 1;
      g.strokeStyle = stroke;
      g.lineJoin = "round";
      for (const p of traces) {
        g.beginPath();
        p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.stroke();
        for (const [x, y] of [p[0], p[p.length - 1]]) {
          g.beginPath(); g.arc(x, y, 2.6, 0, Math.PI * 2); g.strokeStyle = via; g.stroke(); g.strokeStyle = stroke;
        }
      }
      return c;
    };

    const setup = () => {
      const r = cv.getBoundingClientRect();
      w = r.width; h = r.height; dpr = 1;
      cv.width = w * dpr; cv.height = h * dpr;
      traces = makeTraces(w, h);
      lens = traces.map(lengths);
      dim = layer("rgba(236,236,236,0.045)", "rgba(236,236,236,0.08)");
      lit = layer("rgba(240,116,62,0.55)", "rgba(240,116,62,0.9)");
      pulses = Array.from({ length: Math.round(traces.length * 0.35) }, () => ({ t: Math.floor(Math.random() * traces.length), d: Math.random() * 300, v: 40 + Math.random() * 90 }));
    };

    let last = performance.now();
    let skip = false;
    const frame = (now: number) => {
      skip = !skip;
      if (skip) { raf = requestAnimationFrame(frame); return; } // every other frame is plenty for a background
      if (!dim.width || !dim.height) { raf = requestAnimationFrame(frame); return; } // hidden or zero-size: nothing to draw
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      mouse.x += (mouse.tx - mouse.x) * 0.12;
      mouse.y += (mouse.ty - mouse.y) * 0.12;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      ctx.drawImage(dim, 0, 0);
      ctx.scale(dpr, dpr);

      // spotlight: the board lights up around the cursor
      if (mouse.x > -500) {
        ctx.save();
        const grad = ctx.createRadialGradient(mouse.x, mouse.y, 0, mouse.x, mouse.y, 220);
        grad.addColorStop(0, "rgba(240,116,62,0.10)");
        grad.addColorStop(1, "rgba(240,116,62,0)");
        ctx.fillStyle = grad;
        ctx.fillRect(mouse.x - 220, mouse.y - 220, 440, 440);
        ctx.beginPath(); ctx.arc(mouse.x, mouse.y, 170, 0, Math.PI * 2); ctx.clip();
        ctx.globalAlpha = 0.5;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(lit, 0, 0);
        ctx.restore();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }

      // pulses with fading tails
      ctx.lineCap = "round";
      for (const p of pulses) {
        const tr = traces[p.t], L = lens[p.t], total = L[L.length - 1];
        p.d += p.v * dt;
        if (p.d - 60 > total) { p.t = Math.floor(Math.random() * traces.length); p.d = 0; p.v = 40 + Math.random() * 90; continue; }
        const head = at(tr, L, Math.min(p.d, total));
        for (let k = 0; k < 6; k++) {
          const a = at(tr, L, Math.max(0, Math.min(total, p.d - k * 9)));
          const b = at(tr, L, Math.max(0, Math.min(total, p.d - (k + 1) * 9)));
          ctx.strokeStyle = `rgba(240,116,62,${0.55 * (1 - k / 6)})`;
          ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
        }
        if (p.d <= total) {
          ctx.fillStyle = "rgba(255,200,160,0.9)";
          ctx.beginPath(); ctx.arc(head[0], head[1], 1.6, 0, Math.PI * 2); ctx.fill();
        }
      }
      if (!reduce) raf = requestAnimationFrame(frame);
    };

    setup();
    raf = requestAnimationFrame(frame);
    const ro = new ResizeObserver(() => setup());
    ro.observe(cv);
    const move = (e: PointerEvent) => {
      const r = cv.getBoundingClientRect();
      mouse.tx = e.clientX - r.left; mouse.ty = e.clientY - r.top;
      if (mouse.x < -500) { mouse.x = mouse.tx; mouse.y = mouse.ty; }
    };
    const leave = () => { mouse.tx = -999; mouse.ty = -999; mouse.x = -999; };
    window.addEventListener("pointermove", move);
    document.addEventListener("pointerleave", leave);
    const vis = () => { cancelAnimationFrame(raf); if (!document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } };
    document.addEventListener("visibilitychange", vis);
    return () => {
      cancelAnimationFrame(raf); ro.disconnect();
      window.removeEventListener("pointermove", move);
      document.removeEventListener("pointerleave", leave);
      document.removeEventListener("visibilitychange", vis);
    };
  }, []);
  return <canvas ref={ref} className={`pointer-events-none h-full w-full ${className}`} />;
}
