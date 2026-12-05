import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Teardown, TPart } from "../teardown";
import { batteryTex, grilleTex, kindOf, pcbTex, screenTex, type PartKind } from "./parts3d";

/*
  Real device models, built in Blender by tools/blender/build_devices.py and exported to public/models.
  Each part is one node carrying `kind` (which part it stands for) and `layer` (its place in the
  exploded stack). The teardown viewer matches Gemini's parts to these nodes by kind; anything it
  can't match is still modelled procedurally, so every part in the list stays visible and clickable.
*/

export interface DeviceModel {
  key: "phone" | "mouse" | "laptop" | "case";
  /** check Gemini's size has roughly this model's proportions before using it */
  strict?: boolean;
  /** explode along this axis instead of the thinnest one */
  axis?: 0 | 1 | 2;
  /** nodes marked hinge swing about the x axis through pivot (mm, three coords): rest angle at explode 0, flat when spread */
  hinge?: { pivot: [number, number, number]; rest: number };
  /** size in mm along three's x (width), y (up), z (toward the viewer) */
  dims: [number, number, number];
  url: string;
}

export const MODELS: Record<DeviceModel["key"], DeviceModel> = {
  phone: { key: "phone", dims: [71, 143, 8], url: "/models/phone.glb", strict: true },
  mouse: { key: "mouse", dims: [62, 38, 115], url: "/models/mouse.glb", strict: true },
  laptop: { key: "laptop", dims: [304, 14, 212], url: "/models/laptop.glb", axis: 1, hinge: { pivot: [0, 3, -106.3], rest: 70 } },
  case: { key: "case", dims: [64, 50, 24], url: "/models/earbuds.glb", axis: 1 },
};

/**
 * Same kind of object, whichever way round Gemini measured it: compare the sorted proportions
 * (thin / long and mid / long), allowing about 2x either way. A desk phone is not a smartphone;
 * a mouse measured on its side is still a mouse. The viewer uses the model's own size and axes.
 */
const shapeOf = (d: number[]) => { const s = [...d].sort((a, b) => a - b); return [s[0] / s[2], s[1] / s[2]]; };
const sameShape = (a: number[], b: number[]) => shapeOf(a).every((r, i) => { const q = r / Math.max(1e-6, shapeOf(b)[i]); return q > 0.5 && q < 2; });

/** The Blender model for this teardown, if there is one whose shape lines up with it. */
export function modelFor(t: Teardown): DeviceModel | null {
  const text = `${t.name} ${t.model_guess ?? ""} ${t.category ?? ""}`.toLowerCase();
  const m = /earbud|airpod|ear ?bud|earphone|\btws\b|charging case|\bbuds\b/.test(text) ? MODELS.case
    : /laptop|notebook|macbook|chromebook|ultrabook|thinkpad/.test(text) ? MODELS.laptop
    : /\bmouse\b|\bmice\b/.test(text) ? MODELS.mouse
    : /phone|smartphone|iphone|android|pixel|galaxy/.test(text) && !/headphone|earphone|microphone/.test(text) ? MODELS.phone
    : null;
  if (!m || !m.strict) return m;
  return sameShape([t.size.w, t.size.h, t.size.d], m.dims) ? m : null;
}

export interface ModelNode { obj: THREE.Object3D; kind: string; layer: number; name: string; hint: string[]; pair?: string; outer: boolean; hinge: boolean }
export interface LoadedModel { nodes: ModelNode[]; maxLayer: number }

const cache = new Map<string, Promise<LoadedModel>>();
const loader = new GLTFLoader();

const ENV_SCALE: Record<string, number> = { back_glass: 0.3, bump: 0.35, glass_black: 0.55, black_gloss: 0.45, mouse_shell: 0.55, lap_alu: 0.7, lap_alu_dark: 0.6, trackpad: 0.5, case_white: 0.5, magnet: 0.6, copper: 0.7 };

/**
 * three ignores envMapIntensity for materials lit by scene.environment, so a material that wants
 * its own reflection strength gets the environment map set on it directly.
 */
export function applyEnvScale(root: THREE.Object3D, env: THREE.Texture | null) {
  if (!env) return;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.MeshStandardMaterial[]) {
      const s = m.userData?.envScale;
      if (typeof s !== "number" || m.envMap === env) continue;
      m.envMap = env;
      m.envMapIntensity = s;
      m.needsUpdate = true;
    }
  });
}

/** Paint the app's own canvas textures onto the materials Blender left blank for them. */
function dress(root: THREE.Object3D) {
  const maps: Record<string, () => THREE.Texture> = { pcb: pcbTex, screen: screenTex, battery: batteryTex, grille: grilleTex };
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = mesh.receiveShadow = true;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats as THREE.MeshStandardMaterial[]) {
      const base = m.name.replace(/\.\d+$/, "");
      // dark glass and gloss would mirror the whole studio and turn pale grey: give them a weaker reflection
      if (base in ENV_SCALE) m.userData.envScale = ENV_SCALE[base];
      const tex = maps[base];
      if (tex && !m.map) {
        // glTF UVs are top-down; the shared canvas textures are bottom-up, so use a flipped copy
        const t = tex().clone();
        t.flipY = false;
        t.needsUpdate = true;
        m.map = t;
        m.color.set("#ffffff");
        if (base === "screen") { m.emissiveMap = t; m.emissive.set("#ffffff"); m.emissiveIntensity = 0.35; }
      }
    }
  });
}

export function loadModel(m: DeviceModel): Promise<LoadedModel> {
  let p = cache.get(m.url);
  if (!p) {
    p = loader.loadAsync(m.url).then((gltf) => {
      dress(gltf.scene);
      const nodes: ModelNode[] = [];
      for (const o of gltf.scene.children) {
        const kind = String(o.userData.kind ?? "");
        if (!kind) continue;
        const u = o.userData;
        nodes.push({
          obj: o, kind, layer: Number(u.layer ?? 0), name: o.name,
          hint: words(String(u.hint ?? "")), pair: u.pair ? String(u.pair) : undefined, outer: !!u.outer, hinge: !!u.hinge,
        });
      }
      return { nodes, maxLayer: Math.max(1, ...nodes.map((n) => n.layer)) };
    });
    p.catch(() => cache.delete(m.url));
    cache.set(m.url, p);
  }
  return p;
}

/** A deep copy of a model node with its own materials, safe to restyle without touching the cached model. */
export function instantiate(obj: THREE.Object3D) {
  const copy = obj.clone(true);
  const mats = new Map<THREE.Material, THREE.Material>();
  copy.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const own = (m: THREE.Material) => { if (!mats.has(m)) mats.set(m, m.clone()); return mats.get(m)!; };
    mesh.material = Array.isArray(mesh.material) ? mesh.material.map(own) : own(mesh.material);
  });
  return copy;
}

const SHELLS = new Set(["shell", "shell-dome", "shell-base"]);

const words = (t: string) => t.toLowerCase().split(/[^a-z0-9.]+/).filter((w) => w.length > 1).map((w) => (w.length > 3 ? w.replace(/s$/, "") : w));

/**
 * Match parts to model nodes by score: same kind, any shell for a shell, and words in the part's name
 * that the node's hint lists ("Lid Alignment Magnets" finds the magnets, not the lid). Best pairs first.
 * Returns part id -> node, and the nodes nobody claimed.
 */
export function assignNodes(parts: TPart[], nodes: ModelNode[], bodyShape: string) {
  const out = new Map<string, ModelNode>();
  const cands: { id: string; n: ModelNode; s: number }[] = [];
  for (const p of parts) {
    const k = kindOf(p.name, p.material, bodyShape) as PartKind;
    const w = new Set(words(p.name));
    for (const n of nodes) {
      let s = n.kind === k ? 3 : SHELLS.has(k) && SHELLS.has(n.kind) ? 2 : 0;
      for (const h of n.hint) if (w.has(h)) s += 2;
      if ((k === "port" && n.kind === "board") || (k === "lens" && n.kind === "camera") || (k === "camera" && n.kind === "lens")) s += 1;
      if (s >= 2 || (s >= 1 && n.kind === k)) cands.push({ id: p.id, n, s });
    }
  }
  cands.sort((a, b) => b.s - a.s);
  const taken = new Set<ModelNode>();
  for (const c of cands) {
    if (out.has(c.id) || taken.has(c.n)) continue;
    out.set(c.id, c.n);
    taken.add(c.n);
  }
  return { byPart: out, spare: nodes.filter((n) => !taken.has(n)) };
}
