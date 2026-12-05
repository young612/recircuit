import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/*
  The device's real body, lofted from a silhouette.
  Gemini gives the body's half-width (outline) and height (profile) at 9 stations along its length.
  We sweep a cross-section along the length: a superellipse whose width and height follow those curves,
  with rounded ends. Shells are cut from this same body (top half / bottom half), so they always match
  each other and the device's real shape, and inner parts can be fitted inside it.

  Loft frame: X = width, Y = height (the device's thinnest side), Z = length (-L/2 .. +L/2).
*/

export type BodyStyle = "rounded" | "slab" | "box" | "cylinder";

export interface BodySpec {
  L: number; // length
  Wd: number; // full width
  Ht: number; // full height
  outline: number[]; // half-width fraction 0..1 at stations front(-L/2) → back(+L/2)
  profile: number[]; // height fraction 0..1 at the same stations
  style: BodyStyle;
}

/** Smooth Catmull-Rom sample of a station array at s ∈ [0,1]. */
function smooth(arr: number[], s: number) {
  const n = arr.length - 1;
  const x = Math.min(n, Math.max(0, s * n));
  const i = Math.min(n - 1, Math.floor(x));
  const t = x - i;
  const p0 = arr[Math.max(0, i - 1)], p1 = arr[i], p2 = arr[Math.min(n, i + 1)], p3 = arr[Math.min(n, i + 2)];
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);
}

/**
 * Blunt rounded ends, like a capsule: inside the last "cap" fraction of the length the cross-section
 * shrinks along a quarter circle, everywhere else it is untouched. (A whole-length falloff makes a
 * pointed nose instead.)
 */
const capRound = (s: number, cap: number) => {
  const e = Math.min(s, 1 - s);
  if (e >= cap) return 1;
  const t = 1 - e / cap;
  return Math.sqrt(Math.max(0, 1 - t * t));
};

const EXP: Record<BodyStyle, number> = { rounded: 2.3, slab: 7, box: 9, cylinder: 2 };

export function bodyFns(spec: BodySpec) {
  const n = EXP[spec.style];
  const baseH = spec.Ht * 0.1; // flat-ish underside for rounded bodies (a mouse sits on a base)
  const y0 = -spec.Ht / 2;
  // end caps: about half the body width long, so ends are round like a real mouse nose or remote
  const cap = spec.style === "rounded" || spec.style === "cylinder"
    ? Math.min(0.3, (spec.Wd / spec.L) * 0.5)
    : Math.min(0.08, (Math.min(spec.Wd, spec.Ht) / spec.L) * 0.5);
  const halfW = (s: number) => (spec.Wd / 2) * Math.max(0.02, smooth(spec.outline, s)) * capRound(s, cap);
  // (capRound is 0 at s = 0 and s = 1, so the body closes at both ends)
  const prof = (s: number) => Math.max(0.05, smooth(spec.profile, s)) * Math.pow(capRound(s, cap), 0.7);
  /** cross-section point at station s and angle a (0..2π, 0 = +X, π/2 = top) */
  const point = (s: number, a: number) => {
    const c = Math.cos(a), sn = Math.sin(a);
    const x = halfW(s) * Math.sign(c) * Math.pow(Math.abs(c), 2 / n);
    let y: number;
    if (spec.style === "rounded") {
      y = sn >= 0 ? y0 + baseH + (spec.Ht - baseH) * prof(s) * Math.pow(sn, 2 / n) : y0 + baseH - baseH * Math.pow(Math.abs(sn), 1 / 6);
    } else {
      y = (spec.Ht / 2) * prof(s) * Math.sign(sn) * Math.pow(Math.abs(sn), 2 / n);
    }
    return new THREE.Vector3(x, y, (s - 0.5) * spec.L);
  };
  /** top and bottom of the body at station s, at a sideways fraction xf (-1..1) of the half-width */
  const topY = (s: number, xf: number) => {
    const k = Math.pow(Math.max(0, 1 - Math.pow(Math.min(1, Math.abs(xf)), n)), 1 / n);
    return spec.style === "rounded" ? y0 + baseH + (spec.Ht - baseH) * prof(s) * k : (spec.Ht / 2) * prof(s) * k;
  };
  // a rounded body's base is flat, curling up to the seam at its edge (the lower arc of `point`)
  const bottomY = (s: number, xf: number) => spec.style === "rounded"
    ? y0 + baseH * (1 - Math.pow(Math.max(0, 1 - Math.pow(Math.min(1, Math.abs(xf)), n)), 1 / 12))
    : -topY(s, xf);
  /** Is a point (loft frame) inside the body? */
  const contains = (x: number, y: number, z: number) => {
    const s = z / spec.L + 0.5;
    if (s <= 0 || s >= 1) return false;
    const hw = halfW(s);
    if (Math.abs(x) >= hw) return false;
    const xf = x / hw;
    return y < topY(s, xf) && y > bottomY(s, xf);
  };
  /** Outward surface normal at station s, section angle a. */
  const normal = (s: number, a: number) => {
    const e = 1e-3;
    const ds = point(Math.min(1, s + e), a).sub(point(Math.max(0, s - e), a));
    const da = point(s, a + e).sub(point(s, a - e));
    const nrm = new THREE.Vector3().crossVectors(da, ds).normalize();
    const p = point(s, a);
    if (nrm.x * p.x + nrm.y * (p.y - (topY(s, 0) + bottomY(s, 0)) / 2) < 0) nrm.negate();
    return nrm;
  };
  /** The section angle whose surface point sits at sideways fraction xf (upper or lower half). */
  const angleAt = (xf: number, upper: boolean) => {
    const a = Math.acos(Math.sign(xf) * Math.pow(Math.min(1, Math.abs(xf)), n / 2));
    return upper ? a : -a;
  };
  return { halfW, prof, point, topY, bottomY, contains, normal, angleAt };
}

/** Build part of the body: the top half (a shell), the bottom half (a base), or all of it. */
export function bodyGeometry(spec: BodySpec, piece: "top" | "bottom" | "full", inset = 0) {
  const { point } = bodyFns({ ...spec, Wd: spec.Wd - inset * 2, Ht: spec.Ht - inset * 2, L: spec.L - inset * 2 });
  const S = 72, R = piece === "full" ? 96 : 48;
  const a0 = piece === "bottom" ? Math.PI : 0;
  const span = piece === "full" ? Math.PI * 2 : Math.PI;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (let i = 0; i <= S; i++) {
    const s = i / S; // 0 and 1 included: the ends close to a point instead of being cut off
    for (let j = 0; j <= R; j++) {
      const p = point(s, a0 + (span * j) / R);
      pos.push(p.x, p.y, p.z);
      uv.push(j / R, s);
    }
  }
  const row = R + 1;
  for (let i = 0; i < S; i++) for (let j = 0; j < R; j++) {
    const a = i * row + j, b = a + row;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A thin seam line where the top shell meets the base, so the split reads clearly. */
export function seamGeometry(spec: BodySpec) {
  const { point } = bodyFns(spec);
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 120; i++) pts.push(point(i / 120, 0));
  for (let i = 120; i >= 0; i--) pts.push(point(i / 120, Math.PI));
  return new THREE.BufferGeometry().setFromPoints(pts);
}

/**
 * A shell with real wall thickness: the outer surface, the inner surface `wall` further in, and the rim
 * along the cut where they meet. Exploded, it reads as a moulded part instead of a paper-thin skin.
 */
export function shellGeometry(spec: BodySpec, piece: "top" | "bottom", wall: number) {
  const outer = bodyGeometry(spec, piece);
  const inner = bodyGeometry(spec, piece, wall);
  const ii = inner.index!.array as ArrayLike<number>, flipped: number[] = [];
  for (let i = 0; i < ii.length; i += 3) flipped.push(ii[i], ii[i + 2], ii[i + 1]); // face into the cavity
  inner.setIndex(flipped);
  inner.computeVertexNormals();
  const o = bodyFns(spec), n = bodyFns({ ...spec, Wd: spec.Wd - wall * 2, Ht: spec.Ht - wall * 2, L: spec.L - wall * 2 });
  const S = 72, a0 = piece === "bottom" ? Math.PI : 0;
  const pos: number[] = [], uv: number[] = [], idx: number[] = [];
  for (const a of [a0, a0 + Math.PI]) {
    const first = pos.length / 3;
    for (let i = 0; i <= S; i++) {
      const s = i / S, po = o.point(s, a), pi = n.point(s, a);
      pos.push(po.x, po.y, po.z, pi.x, pi.y, pi.z);
      uv.push(0, s, 1, s);
      if (i < S) { const k = first + i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
  }
  const rim = new THREE.BufferGeometry();
  rim.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  rim.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  rim.setIndex(idx);
  rim.computeVertexNormals();
  return mergeGeometries([outer, inner, rim])!;
}

/* default silhouettes when Gemini gives none (stations front → back) */
export const DEFAULT_SHAPES: Record<BodyStyle, { outline: number[]; profile: number[] }> = {
  rounded: { outline: [0.62, 0.86, 0.96, 1, 1, 0.98, 0.94, 0.86, 0.7], profile: [0.4, 0.62, 0.8, 0.92, 1, 0.98, 0.9, 0.76, 0.55] },
  slab: { outline: [1, 1, 1, 1, 1, 1, 1, 1, 1], profile: [1, 1, 1, 1, 1, 1, 1, 1, 1] },
  box: { outline: [1, 1, 1, 1, 1, 1, 1, 1, 1], profile: [1, 1, 1, 1, 1, 1, 1, 1, 1] },
  cylinder: { outline: [1, 1, 1, 1, 1, 1, 1, 1, 1], profile: [1, 1, 1, 1, 1, 1, 1, 1, 1] },
};

/** Is the silhouette shaped (a mouse, a controller) rather than a plain slab or box? */
export const isShaped = (spec: BodySpec) =>
  spec.style === "rounded" || spec.style === "cylinder" ||
  Math.min(...spec.outline) < 0.85 || Math.max(...spec.profile) - Math.min(...spec.profile) > 0.15;
