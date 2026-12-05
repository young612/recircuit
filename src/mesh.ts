import { useEffect, useState } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { toJpeg } from "./teardown";

/*
  The real 3D shape of the scanned device, generated from the photo by Modly (see server/mesh.ts).
  A scan shows the estimated model right away; when the mesh is ready it replaces the estimated body.
  Meshes are kept in IndexedDB (too big for localStorage), keyed by the teardown's meshKey.
*/

export type MeshStatus = "queued" | "running" | "done" | "error" | "off";
export interface MeshState { status: MeshStatus; progress: number; step?: string; message?: string }
export interface DeviceMesh { geometry: THREE.BufferGeometry; map: THREE.Texture | null }

/* ---- IndexedDB ---- */
const DB = "recircuit-mesh", STORE = "glb";
const db = () => new Promise<IDBDatabase>((res, rej) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE);
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
});
async function put(key: string, v: ArrayBuffer) {
  const d = await db();
  await new Promise<void>((res, rej) => { const tx = d.transaction(STORE, "readwrite"); tx.objectStore(STORE).put(v, key); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); });
}
async function get(key: string) {
  const d = await db();
  return new Promise<ArrayBuffer | undefined>((res, rej) => { const r = d.transaction(STORE).objectStore(STORE).get(key); r.onsuccess = () => res(r.result as ArrayBuffer | undefined); r.onerror = () => rej(r.error); });
}

/* ---- job state, shared by every page ---- */
const states = new Map<string, MeshState>();
const subs = new Set<() => void>();
const setState = (k: string, s: MeshState) => { states.set(k, s); subs.forEach((f) => f()); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function startMesh(key: string, dataUrl: string) {
  setState(key, { status: "queued", progress: 0 });
  try {
    const image = await toJpeg(dataUrl, 1024);
    const r = await fetch("/api/mesh", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image }) });
    const b = (await r.json().catch(() => ({}))) as { id?: string; error?: string; message?: string };
    if (!r.ok || !b.id) return setState(key, { status: b.error === "no_modly" ? "off" : "error", progress: 0, message: b.message });
    for (let tries = 0; tries < 900; tries++) {
      await sleep(1500);
      const s = (await (await fetch(`/api/mesh/${b.id}`)).json()) as { status: string; progress: number; step: string; error: string | null };
      if (s.status === "done") break;
      if (s.status === "error" || s.status === "cancelled") return setState(key, { status: "error", progress: 0, message: s.error ?? "Modly couldn't build the mesh." });
      const p = s.progress > 1 ? s.progress / 100 : s.progress;
      setState(key, { status: "running", progress: Math.max(0, Math.min(1, p || 0)), step: s.step });
    }
    const f = await fetch(`/api/mesh/${b.id}/file`);
    if (!f.ok) return setState(key, { status: "error", progress: 0, message: "Couldn't download the mesh from Modly." });
    await put(key, await f.arrayBuffer());
    setState(key, { status: "done", progress: 1 });
  } catch (e) {
    setState(key, { status: "error", progress: 0, message: (e as Error).message });
  }
}

/** One geometry for the whole GLB (world transforms applied), with smooth normals. */
async function parse(buf: ArrayBuffer): Promise<DeviceMesh> {
  const gltf = await new GLTFLoader().parseAsync(buf, "");
  gltf.scene.updateMatrixWorld(true);
  const geos: THREE.BufferGeometry[] = [];
  let map: THREE.Texture | null = null;
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    let g = m.geometry.clone().applyMatrix4(m.matrixWorld);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (g.index) g = g.toNonIndexed();
    for (const name of Object.keys(g.attributes)) if (!["position", "normal", "uv"].includes(name)) g.deleteAttribute(name);
    geos.push(g);
    const mat = m.material as THREE.MeshStandardMaterial;
    if (!map && mat?.map) map = mat.map;
  });
  if (!geos.length) throw new Error("The mesh file had no geometry.");
  const allUv = geos.every((g) => g.attributes.uv);
  if (!allUv) geos.forEach((g) => g.deleteAttribute("uv"));
  const geometry = geos.length === 1 ? geos[0] : mergeGeometries(geos)!;
  return { geometry, map: allUv ? map : null };
}

/** The mesh for a scan (null until it's ready) and how its generation is going. */
export function useDeviceMesh(key?: string) {
  const [state, setLocal] = useState<MeshState | null>(key ? states.get(key) ?? null : null);
  const [mesh, setMesh] = useState<DeviceMesh | null>(null);
  useEffect(() => {
    setMesh(null);
    if (!key) { setLocal(null); return; }
    let alive = true;
    const load = () => get(key).then((buf) => buf && parse(buf)).then((m) => { if (alive && m) setMesh(m); }).catch(() => {});
    const onChange = () => {
      const s = states.get(key) ?? null;
      setLocal(s);
      if (s?.status === "done") load();
    };
    subs.add(onChange);
    load(); // already generated in an earlier visit
    setLocal(states.get(key) ?? null);
    return () => { alive = false; subs.delete(onChange); };
  }, [key]);
  return { state, mesh };
}
