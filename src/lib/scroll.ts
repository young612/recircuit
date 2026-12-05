/*
  Small helpers for the landing's pinned sections. One requestAnimationFrame loop is shared by every
  section; each one reads its own progress and writes styles straight onto its elements, so nothing
  goes through React state while scrolling except discrete changes.
*/

export const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));
/** Where v sits between a and b, clamped to 0–1. Every beat is written in this unit. */
export const range = (v: number, a: number, b: number) => clamp((v - a) / (b - a));
export const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;
export const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** 0 when the section's top meets the viewport top, 1 when its pinned child is about to unpin. */
export function pinProgress(el: HTMLElement) {
  const rect = el.getBoundingClientRect();
  const vh = window.innerHeight;
  return { p: clamp(-rect.top / Math.max(1, rect.height - vh)), rect, vh };
}

type Frame = () => void;
const subscribers = new Set<Frame>();
let raf = 0;
const loop = () => {
  subscribers.forEach((fn) => fn());
  raf = subscribers.size ? requestAnimationFrame(loop) : 0;
};

/** Run render(p) for one pinned section, only while it is on screen and only when something moved. */
export function drive(section: HTMLElement, render: (p: number) => void) {
  let last = -1, lastW = 0;
  const fn = () => {
    const { p, rect, vh } = pinProgress(section);
    if (rect.bottom < 0 || rect.top > vh) return;
    const w = window.innerWidth;
    if (Math.abs(p - last) < 0.00005 && w === lastW) return;
    last = p; lastW = w;
    render(p);
  };
  subscribers.add(fn);
  if (!raf) raf = requestAnimationFrame(loop);
  return () => { subscribers.delete(fn); };
}

/** Sizes an inline-block, nowrap element so it runs exactly edge to edge of its parent. */
export function fitText(el: HTMLElement, fill = 1) {
  const parent = el.parentElement!;
  const PROBE = 100;
  const fit = () => {
    el.style.fontSize = `${PROBE}px`;
    const cs = getComputedStyle(parent);
    const available = parent.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const natural = el.offsetWidth;
    if (natural > 0) el.style.fontSize = `${(PROBE * available * fill) / natural}px`;
  };
  fit();
  document.fonts?.ready.then(fit);
  const ro = new ResizeObserver(fit);
  ro.observe(parent);
  return () => ro.disconnect();
}
