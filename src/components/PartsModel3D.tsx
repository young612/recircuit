import { useEffect, useRef, type MutableRefObject } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { SMAAPass } from "three/examples/jsm/postprocessing/SMAAPass.js";
import { FATE, type Fate, type Teardown, type TPart } from "../teardown";
import { baseMaterial, buildCanonical, buildPart, contactShadow, kindOf, type PartKind } from "./parts3d";
import { bodyFns, bodyGeometry, DEFAULT_SHAPES, isShaped, seamGeometry, shellGeometry, type BodySpec, type BodyStyle } from "./body3d";
import { addOutlines, type Outlines } from "./outline3d";
import type { DeviceMesh } from "../mesh";

/** Cut a mesh in two along an axis by triangle centre: [top (+), bottom (-)]. */
function splitMesh(g: THREE.BufferGeometry, axis: number): [THREE.BufferGeometry, THREE.BufferGeometry] {
  const names = ["position", "normal", "uv"].filter((n) => g.attributes[n]);
  const pos = g.attributes.position.array as ArrayLike<number>;
  const out = [names.map(() => [] as number[]), names.map(() => [] as number[])];
  const tris = g.attributes.position.count / 3;
  for (let t = 0; t < tris; t++) {
    const c = pos[t * 9 + axis] + pos[t * 9 + 3 + axis] + pos[t * 9 + 6 + axis];
    const side = c >= 0 ? 0 : 1;
    names.forEach((n, k) => {
      const a = g.attributes[n], is = a.itemSize, arr = a.array as ArrayLike<number>;
      for (let i = t * 3 * is; i < (t + 1) * 3 * is; i++) out[side][k].push(arr[i]);
    });
  }
  return out.map((lists) => {
    const r = new THREE.BufferGeometry();
    names.forEach((n, k) => r.setAttribute(n, new THREE.Float32BufferAttribute(lists[k], g.attributes[n].itemSize)));
    return r;
  }) as [THREE.BufferGeometry, THREE.BufferGeometry];
}

/** Soft-touch moulded plastic (a mouse or remote shell): satin, with a faint velvet sheen at grazing angles. */
function softTouch(m: THREE.MeshPhysicalMaterial) {
  Object.assign(m, { roughness: 0.58, clearcoat: 0.14, clearcoatRoughness: 0.55, sheen: 0.3, sheenRoughness: 0.75 });
  m.sheenColor.set("#ffffff");
}

/** Largest real size (mm, longest side first) of small parts, whose box from the photo is only a rough guess. */
const MAX_MM: Partial<Record<PartKind, [number, number, number]>> = {
  sensor: [21, 16, 7], lens: [21, 16, 7], mic: [10, 10, 4], port: [10, 9, 4], motor: [12, 10, 10], capacitor: [20, 12, 12],
};

/** Index buffer for a patch made of a centre point and R rings of Q points. */
function ringIndex(R: number, Q: number) {
  const idx: number[] = [];
  for (let q = 0; q < Q; q++) idx.push(0, 1 + q, 1 + ((q + 1) % Q));
  for (let r = 1; r < R; r++) for (let q = 0; q < Q; q++) {
    const i0 = 1 + (r - 1) * Q + q, i1 = 1 + (r - 1) * Q + ((q + 1) % Q);
    idx.push(i0, i0 + Q, i1, i1, i0 + Q, i1 + Q);
  }
  return idx;
}

/*
  An exploded, realistic-looking 3D teardown built from Gemini's part list. Each part is modelled by
  type (screen, board, battery, lens, cable...) in the same style as the home-page phone, then the
  parts separate in layers along the device's thinnest side. Fate shows as a soft tint and coloured
  labels; "colour by fate" paints each part fully green / orange / yellow.
*/

/** Imperative camera moves, used by the hand controls. */
export interface ModelControls {
  rotate: (yaw: number, pitch: number) => void;
  zoom: (logDelta: number) => void;
  pan: (dx: number, dy: number) => void;
}

interface Props {
  teardown: Teardown;
  explode: number;
  selected: string | null;
  show: Record<Fate, boolean>;
  coded?: boolean;
  /** guided disassembly: parts in the current step lift out and glow, removed parts slide away */
  focusIds?: string[];
  removedIds?: string[];
  onPick: (id: string | null) => void;
  controlsRef?: MutableRefObject<ModelControls | null>;
  /** the real shape from Modly; replaces the estimated body when present */
  mesh?: DeviceMesh | null;
}

type Tinted = { mat: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial; base: THREE.Color };

export function PartsModel3D(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const live = useRef(props);
  live.current = props;

  useEffect(() => {
    const el = host.current!;
    const { teardown, mesh: realMesh } = live.current;
    const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(1.75, window.devicePixelRatio));
    // soft shadows from the key light
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.domElement.style.cssText = "width:100%;height:100%;display:block";
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.9;
    // the stage's radial gradient, rendered by three so post-processing can see it
    const bgCanvas = document.createElement("canvas");
    bgCanvas.width = bgCanvas.height = 512;
    const bgc = bgCanvas.getContext("2d")!;
    const bgGrad = bgc.createRadialGradient(256, 230, 0, 256, 256, 360);
    bgGrad.addColorStop(0, "#2a2a2a"); bgGrad.addColorStop(0.7, "#1b1b1b"); bgGrad.addColorStop(1, "#161616");
    bgc.fillStyle = bgGrad; bgc.fillRect(0, 0, 512, 512);
    const bgTex = new THREE.CanvasTexture(bgCanvas); bgTex.colorSpace = THREE.SRGBColorSpace;
    scene.background = bgTex;
    scene.add(new THREE.HemisphereLight(0xffffff, 0x1a1a1a, 0.35));
    const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(6, 10, 8); scene.add(key);
    // a copper rim and a near-white fill: enough brand colour to glow, not enough to tint the plastic
    const rim = new THREE.PointLight(0xf0743e, 26, 80); rim.position.set(-10, 4, -8); scene.add(rim);
    const fill = new THREE.PointLight(0xd5dbff, 22, 80); fill.position.set(10, -6, 6); scene.add(fill);

    // scale so the longest side is 10 units
    const { w, h, d } = teardown.size;
    const k = 10 / Math.max(w, h, d);
    const W = w * k, H = h * k, D = d * k;
    const maxDim = Math.max(W, H, D);
    const thinAxis = W <= H && W <= D ? 0 : H <= D ? 1 : 2; // parts separate along this axis

    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 500);
    // look across the explode axis (not down it) so the layers fan out on screen
    const view = thinAxis === 2 ? new THREE.Vector3(1.25, 0.45, 0.7) : thinAxis === 1 ? new THREE.Vector3(1, 0.32, 1.1) : new THREE.Vector3(0.6, 0.45, 1.25);
    camera.position.copy(view.normalize().multiplyScalar(maxDim * 3.1));
    const reframe = (shapedBody: boolean) => {
      if (!shapedBody || thinAxis !== 2) return;
      camera.position.copy(new THREE.Vector3(0.55, 0.62, 1.2).normalize().multiplyScalar(maxDim * 2.9));
    };
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.autoRotate = true;
    controls.autoRotateSpeed = 0.6;
    controls.minDistance = maxDim * 0.8;
    controls.maxDistance = maxDim * 6;
    controls.addEventListener("start", () => (controls.autoRotate = false));

    // hand controls drive the same orbit camera
    if (live.current.controlsRef) {
      const sph = new THREE.Spherical();
      const off = new THREE.Vector3();
      live.current.controlsRef.current = {
        rotate: (yaw, pitch) => {
          controls.autoRotate = false;
          off.copy(camera.position).sub(controls.target);
          sph.setFromVector3(off);
          sph.theta -= yaw;
          sph.phi = Math.min(Math.PI - 0.15, Math.max(0.15, sph.phi - pitch));
          camera.position.copy(controls.target).add(off.setFromSpherical(sph));
        },
        zoom: (dz) => {
          controls.autoRotate = false;
          off.copy(camera.position).sub(controls.target);
          const dist = Math.min(controls.maxDistance, Math.max(controls.minDistance, off.length() * Math.exp(-dz)));
          camera.position.copy(controls.target).add(off.setLength(dist));
        },
        pan: (dx, dy) => {
          controls.autoRotate = false;
          const hh = 2 * camera.position.distanceTo(controls.target) * Math.tan((camera.fov * Math.PI) / 360);
          const move = new THREE.Vector3(-dx * hh * camera.aspect, dy * hh, 0).applyQuaternion(camera.quaternion);
          camera.position.add(move);
          controls.target.add(move);
        },
      };
    }

    // floor: a soft contact blob plus real cast shadows from the key light
    const floorY = -H / 2 - maxDim * 0.75;
    const shadow = contactShadow(maxDim * 1.1);
    shadow.position.y = floorY + 0.002;
    scene.add(shadow);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(maxDim * 12, maxDim * 12), new THREE.ShadowMaterial({ opacity: 0.22 }));
    floor.rotation.x = -Math.PI / 2; floor.position.y = floorY; floor.receiveShadow = true;
    scene.add(floor);
    key.position.set(maxDim * 0.2, maxDim * 2.2, maxDim * 0.3); // near overhead: shadows land under the model, not behind it
    key.castShadow = true;
    key.shadow.mapSize.set(2048, 2048);
    const sc = key.shadow.camera as THREE.OrthographicCamera;
    sc.left = sc.bottom = -maxDim * 1.6; sc.right = sc.top = maxDim * 1.6; sc.near = 0.1; sc.far = maxDim * 6;
    key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 4;

    // ---- the device's real body, lofted from its silhouette (see body3d.ts) ----
    // loft frame: X = width, Y = thickness (the thin axis), Z = length
    const dimsArr = [W, H, D];
    const others = [0, 1, 2].filter((a) => a !== thinAxis);
    const lenAxis = dimsArr[others[0]] >= dimsArr[others[1]] ? others[0] : others[1];
    const widAxis = others.find((a) => a !== lenAxis)!;
    const unit = (a: number) => new THREE.Vector3(a === 0 ? 1 : 0, a === 1 ? 1 : 0, a === 2 ? 1 : 0);
    const ex = unit(widAxis), ey = unit(thinAxis), ez = unit(lenAxis);
    if (new THREE.Vector3().crossVectors(ex, ey).dot(ez) < 0) ex.negate();
    const toDevice = new THREE.Matrix4().makeBasis(ex, ey, ez);
    const toLoft = toDevice.clone().invert();
    const styles: BodyStyle[] = ["rounded", "slab", "box", "cylinder"];
    const style: BodyStyle = styles.includes(teardown.body_shape as BodyStyle) ? (teardown.body_shape as BodyStyle) : "box";
    const spec: BodySpec = {
      L: dimsArr[lenAxis], Wd: dimsArr[widAxis], Ht: dimsArr[thinAxis], style,
      outline: teardown.outline?.length ? teardown.outline : DEFAULT_SHAPES[style].outline,
      profile: teardown.profile?.length ? teardown.profile : DEFAULT_SHAPES[style].profile,
    };
    const body = bodyFns(spec);
    const shaped = isShaped(spec);
    reframe(shaped);
    // ---- the real mesh (Modly), fitted to the device: its thinnest side on the thin axis, longest on the length ----
    let real: { top: THREE.BufferGeometry; bottom: THREE.BufferGeometry; full: THREE.BufferGeometry } | null = null;
    if (realMesh) {
      const g = realMesh.geometry.clone();
      g.computeBoundingBox();
      const c = g.boundingBox!.getCenter(new THREE.Vector3());
      const sz = g.boundingBox!.getSize(new THREE.Vector3());
      g.translate(-c.x, -c.y, -c.z);
      const ax = [0, 1, 2].sort((a, b) => sz.getComponent(a) - sz.getComponent(b)); // thin, mid, long
      const cols = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
      cols[ax[0]] = unit(thinAxis); cols[ax[1]] = unit(widAxis); cols[ax[2]] = unit(lenAxis);
      const rot = new THREE.Matrix4().makeBasis(cols[0], cols[1], cols[2]);
      if (rot.determinant() < 0) { cols[ax[1]].negate(); rot.makeBasis(cols[0], cols[1], cols[2]); }
      g.applyMatrix4(rot);
      // one scale for all axes: the mesh's own proportions are better than a guess from the photo
      const k = dimsArr[lenAxis] / Math.max(1e-6, sz.getComponent(ax[2]));
      g.scale(k, k, k);
      g.computeBoundingSphere();
      const [top, bottom] = splitMesh(g, thinAxis);
      real = { top, bottom, full: g };
    }
    const SURFACE_KINDS = ["wheel", "switch", "camera", "lens", "port", "mic", "stick", "dpad", "buttons"];

    // parts, modelled by type
    type Item = { id: string; fate: Fate; group: THREE.Group; base: THREE.Vector3; offset: THREE.Vector3; label: HTMLDivElement; tinted: Tinted[]; outlines: Outlines; shell: "top" | "bottom" | null };
    const sockets: { mesh: THREE.Mesh; top: boolean }[] = []; // dark recesses where parts come through a shell
    const socketMat = new THREE.MeshBasicMaterial({ color: "#050506", side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const rimMat = new THREE.MeshStandardMaterial({ color: "#8d8f97", metalness: 1, roughness: 0.3, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const tongueMat = new THREE.MeshStandardMaterial({ color: "#d4a94e", metalness: 1, roughness: 0.25, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    let topShellGroup: THREE.Group | null = null;
    let bottomShellGroup: THREE.Group | null = null;

    // ---- shaped bodies (see body3d.ts). Inside parts are fitted into the shell's cavity, every vertex
    // checked against the curved walls; visible controls sit on the surface, turned to face out of it,
    // in a dark recess that follows the shell. Nothing else crosses the shell. ----
    const wall = Math.min(spec.Ht, spec.Wd) * 0.045; // shell wall: about 1.5-2 mm on a mouse
    const inset = wall + maxDim * 0.004;
    const cavitySpec = { ...spec, L: spec.L - inset * 2, Wd: spec.Wd - inset * 2, Ht: spec.Ht - inset * 2 };
    const cavity = bodyFns(cavitySpec);
    const lift = maxDim * 0.0016; // recesses float this far off the shell so they never z-fight
    const sAt = (z: number, edge: number) => Math.min(1 - edge, Math.max(edge, z / spec.L + 0.5));
    const qDev = new THREE.Quaternion().setFromRotationMatrix(toDevice);
    type Slot = { s: number; half: number };
    let wheelSlot = null as Slot | null;
    let safe = new THREE.Vector3(), bestRoom = -1; // the roomiest spot in the cavity, where big parts fit best
    for (let i = 1; i < 48; i++) {
      const s = i / 48, room = Math.min(cavity.halfW(s), (cavity.topY(s, 0) - cavity.bottomY(s, 0)) / 2);
      if (room > bestRoom) { bestRoom = room; safe = new THREE.Vector3(0, (cavity.topY(s, 0) + cavity.bottomY(s, 0)) / 2, (s - 0.5) * cavitySpec.L); }
    }
    /** A part's vertices around its centre (loft axes), outermost first so a bad fit fails fast. */
    const pointsOf = (g: THREE.Object3D) => {
      g.updateMatrixWorld(true);
      const pts: THREE.Vector3[] = [], im = new THREE.Matrix4(), c = new THREE.Vector3();
      g.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        if ((m as THREE.InstancedMesh).isInstancedMesh) {
          const inst = m as THREE.InstancedMesh;
          if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
          const bb = m.geometry.boundingBox!;
          for (let i = 0; i < inst.count; i++) {
            inst.getMatrixAt(i, im);
            for (let k = 0; k < 8; k++) pts.push(c.set(k & 1 ? bb.max.x : bb.min.x, k & 2 ? bb.max.y : bb.min.y, k & 4 ? bb.max.z : bb.min.z).applyMatrix4(im).applyMatrix4(m.matrixWorld).applyMatrix4(toLoft).clone());
          }
          return;
        }
        const pos = m.geometry.attributes.position, step = Math.max(1, Math.floor(pos.count / 1500));
        for (let i = 0; i < pos.count; i += step) pts.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(m.matrixWorld).applyMatrix4(toLoft));
      });
      return pts.sort((a, b) => b.lengthSq() - a.lengthSq());
    };
    // space already taken inside the body (loft axes), so parts don't pass through each other
    const occupied: THREE.Box3[] = [];
    /** Bounding boxes round a part's origin (loft axes): one per piece for a part made of separate pieces. */
    const boxesOf = (g: THREE.Object3D) => {
      g.updateMatrixWorld(true);
      return (g.userData.split ? g.children : [g]).map((c) => new THREE.Box3().setFromPoints(pointsOf(c)));
    };
    const occupy = (g: THREE.Object3D, at: THREE.Vector3) => boxesOf(g).forEach((b) => occupied.push(b.translate(at)));
    /**
     * The largest size, nearest Gemini's spot, at which every point of the part is inside the cavity and
     * clear of the parts placed before it. Gemini's spots are rough, so a part may move anywhere inside.
     */
    const fitInside = (pts: THREE.Vector3[], boxes: THREE.Box3[], start: THREE.Vector3) => {
      const fits = (c: THREE.Vector3, f: number) => pts.every((q) => cavity.contains(c.x + q.x * f, c.y + q.y * f, c.z + q.z * f));
      const at = (b: THREE.Box3, c: THREE.Vector3, f: number) => new THREE.Box3(b.min.clone().multiplyScalar(f).add(c), b.max.clone().multiplyScalar(f).add(c));
      const clear = (c: THREE.Vector3, f: number) => boxes.every((b) => { const bb = at(b, c, f).expandByScalar(-maxDim * 0.002); return occupied.every((o) => !o.intersectsBox(bb)); });
      const centres = [0, 0.15, 0.3, 0.45, 0.6, 0.8, 1].map((t) => start.clone().lerp(safe, t));
      for (let i = 1; i < 10; i++) for (const xf of [-0.5, 0, 0.5]) for (let j = 1; j < 6; j++) {
        const s = 0.1 + i * 0.08, top = cavity.topY(s, xf), bot = cavity.bottomY(s, xf);
        centres.push(new THREE.Vector3(xf * cavity.halfW(s), bot + ((top - bot) * j) / 6, (s - 0.5) * cavitySpec.L));
      }
      const tries: { c: THREE.Vector3; f: number; cost: number }[] = [];
      for (const f of [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.42, 0.35, 0.28, 0.22, 0.16]) for (const c of centres) tries.push({ c, f, cost: (1 - f) * 3 + (c.distanceTo(start) / spec.L) * 2 });
      tries.sort((a, b) => a.cost - b.cost);
      // no room left that is clear of everything: at least stay inside the shell
      const hit = tries.find((q) => clear(q.c, q.f) && fits(q.c, q.f)) ?? tries.find((q) => fits(q.c, q.f));
      const best = hit ? { pos: hit.c.clone(), scale: hit.f } : { pos: safe.clone(), scale: 0.12 };
      boxes.forEach((b) => occupied.push(at(b, best.pos, best.scale)));
      return best;
    };
    /** Device-frame rotation turning a part's face (+z) to n, its length (+x) along `along` (loft vectors). */
    const facing = (n: THREE.Vector3, along: THREE.Vector3) => {
      const t = along.clone().addScaledVector(n, -along.dot(n)).normalize();
      const b = new THREE.Vector3().crossVectors(n, t);
      return qDev.clone().multiply(new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(t, b, n)));
    };
    /** A rounded patch lying on the body surface round (s0, a0): hu along the length, hv round the section. */
    const surfacePatch = (s0: number, a0: number, hu: number, hv: number, gap = lift) => {
      const e = 1e-3, R = 6, Q = 36, pos: number[] = [];
      const ds = hu / spec.L, da = hv / Math.max(1e-4, body.point(s0, a0 + e).sub(body.point(s0, a0 - e)).length() / (2 * e));
      const at = (s: number, a: number) => { const q = body.point(s, a).addScaledVector(body.normal(s, a), gap); pos.push(q.x, q.y, q.z); };
      at(s0, a0);
      for (let r = 1; r <= R; r++) for (let q = 0; q < Q; q++) {
        const th = (q / Q) * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th), k = r / R;
        at(Math.min(0.985, Math.max(0.015, s0 + Math.sign(c) * Math.sqrt(Math.abs(c)) * k * ds)), a0 + Math.sign(sn) * Math.sqrt(Math.abs(sn)) * k * da);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(ringIndex(R, Q));
      g.computeVertexNormals(); // lit decals (metal rim, gold tongue) need normals, or they shade to NaN
      return g.applyMatrix4(toDevice);
    };
    /** Where the line through (x, y) along the length leaves the body toward `dir` (±1). */
    const exitZ = (x: number, y: number, dir: number) => {
      if (!body.contains(x, y, 0)) return null;
      let a = 0, b = (dir * spec.L) / 2;
      for (let i = 0; i < 30; i++) { const m = (a + b) / 2; if (body.contains(x, y, m)) a = m; else b = m; }
      return a;
    };
    /** A rounded-rectangle patch on the nose or tail, projected along the length onto the surface. */
    const endPatch = (cx: number, cy: number, hu: number, hv: number, dir: number, gap = lift) => {
      const z0 = exitZ(cx, cy, dir) ?? 0, R = 5, Q = 32, pos: number[] = [];
      const at = (x: number, y: number) => pos.push(x, y, (exitZ(x, y, dir) ?? z0) + dir * gap);
      at(cx, cy);
      for (let r = 1; r <= R; r++) for (let q = 0; q < Q; q++) {
        const th = (q / Q) * Math.PI * 2, c = Math.cos(th), sn = Math.sin(th), k = r / R;
        at(cx + Math.sign(c) * Math.pow(Math.abs(c), 0.35) * k * hu, cy + Math.sign(sn) * Math.pow(Math.abs(sn), 0.35) * k * hv);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      g.setIndex(ringIndex(R, Q));
      g.computeVertexNormals(); // lit decals (metal rim, gold tongue) need normals, or they shade to NaN
      return g.applyMatrix4(toDevice);
    };
    const CONTROLS: PartKind[] = ["switch", "buttons", "stick", "dpad", "mic", "lens", "camera", "port"];
    const placeOnBody = (p: TPart, kind: PartKind, mat: THREE.MeshPhysicalMaterial): { group: THREE.Group; base: THREE.Vector3 } => {
      const lp0 = new THREE.Vector3(p.x * W, p.y * H, p.z * D).applyMatrix4(toLoft); // Gemini's centre
      const dev = new THREE.Vector3(Math.max(0.12, p.w * W), Math.max(0.12, p.h * H), Math.max(0.08, p.d * D));
      const cap = MAX_MM[kind]; // a sensor or port is never as big as a rough box from the photo can make it
      if (cap) [0, 1, 2].sort((a, b) => dev.getComponent(b) - dev.getComponent(a)).forEach((ax, r) => dev.setComponent(ax, Math.min(dev.getComponent(ax), cap[r] * k)));
      const ls = new THREE.Vector3(dev.getComponent(widAxis), dev.getComponent(thinAxis), dev.getComponent(lenAxis)); // loft sizes
      const visible = p.where === "visible";
      const seamY = spec.style === "rounded" ? -spec.Ht * 0.4 : 0; // where top shell and base meet
      const recess = (geo: THREE.BufferGeometry, top: boolean, m: THREE.Material = socketMat) => {
        if (real) return; // a scanned surface: no estimated recess
        const mesh = new THREE.Mesh(geo, m);
        mesh.userData.noOutline = true; mesh.raycast = () => {};
        sockets.push({ mesh, top });
      };
      const group = new THREE.Group();

      // a scroll wheel or dial: upright, axle across the body, about half its radius showing through a slot
      if (kind === "wheel" && visible) {
        const dims = [ls.x, ls.y, ls.z].sort((a, b) => a - b);
        const dia = Math.min((dims[1] + dims[2]) / 2, spec.Ht * 0.5, spec.L * 0.24);
        const thick = Math.min(dims[0], dia * 0.42, spec.Wd * 0.14);
        const s = sAt(lp0.z, 0.2), hw = body.halfW(s);
        const x = Math.abs(lp0.x) < hw * 0.35 ? 0 : THREE.MathUtils.clamp(lp0.x, -hw * 0.45, hw * 0.45);
        group.add(buildCanonical(p.id, "wheel", dia, dia, thick, mat));
        group.quaternion.copy(qDev).multiply(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0)));
        recess(surfacePatch(s, body.angleAt(x / hw, true), dia * 0.5, thick * 0.85), true);
        wheelSlot = { s, half: (dia * 0.56) / spec.L };
        const at = new THREE.Vector3(x, body.topY(s, x / hw) - dia * 0.25, (s - 0.5) * spec.L);
        occupy(group, at);
        return { group, base: at.applyMatrix4(toDevice) };
      }

      // a port near either end: the connector sits just inside the nose, behind an opening in the shell
      if (kind === "port" && visible && Math.abs(lp0.z) > spec.L * 0.3) {
        const dir = Math.sign(lp0.z);
        const u = Math.min(ls.x, spec.Wd * 0.3), v = Math.min(ls.y, spec.Ht * 0.2), t = Math.min(ls.z, spec.L * 0.12);
        const sp = sAt(dir * spec.L * 0.36, 0.05), top = body.topY(sp, 0), bot = body.bottomY(sp, 0);
        const x = THREE.MathUtils.clamp(lp0.x, -spec.Wd * 0.18, spec.Wd * 0.18);
        const y = top - bot > v * 3 ? THREE.MathUtils.clamp(lp0.y, bot + v * 1.2 + wall, top - v * 1.2 - wall) : (top + bot) / 2;
        group.add(buildCanonical(p.id, "port", u, v, t, mat));
        group.quaternion.copy(facing(new THREE.Vector3(0, 0, dir), new THREE.Vector3(1, 0, 0)));
        const fit = fitInside(pointsOf(group), boxesOf(group), new THREE.Vector3(x, y, (exitZ(x, y, dir) ?? dir * spec.L * 0.45) - dir * t * 0.5));
        group.scale.setScalar(fit.scale);
        const onTopShell = y > seamY;
        recess(endPatch(x, y, u * 0.6, v * 0.72, dir, lift * 0.6), onTopShell, rimMat);
        recess(endPatch(x, y, u * 0.5, v * 0.5, dir, lift * 1.2), onTopShell);
        recess(endPatch(x, y, u * 0.3, v * 0.1, dir, lift * 1.8), onTopShell, tongueMat);
        return { group, base: fit.pos.applyMatrix4(toDevice) };
      }

      // visible controls (buttons, sticks, lenses, side ports) and feet: on the surface, facing out of it
      const feet = kind === "generic" && /\b(feet|foot|skates?|glides?|pads?)\b/i.test(p.name);
      if (visible && (CONTROLS.includes(kind) || feet)) {
        const s = sAt(lp0.z, 0.14), hw = body.halfW(s), top0 = body.topY(s, 0), bot0 = body.bottomY(s, 0);
        let a = Math.atan2((lp0.y - (top0 + bot0) / 2) / Math.max(1e-3, (top0 - bot0) / 2), lp0.x / Math.max(1e-3, hw));
        if (feet) a = THREE.MathUtils.clamp(a > 0 ? -a : a, -Math.PI + 0.7, -0.7); // feet always go underneath
        const upper = a >= 0;
        a = upper ? THREE.MathUtils.clamp(a, 0.32, Math.PI - 0.32) : THREE.MathUtils.clamp(a, -Math.PI + 0.32, -0.32);
        const P = body.point(s, a), N = body.normal(s, a);
        const T = body.point(Math.min(0.98, s + 1e-3), a).sub(body.point(Math.max(0.02, s - 1e-3), a)).normalize();
        const side = Math.abs(N.x) > Math.abs(N.y);
        const cap = kind === "switch", round = ["lens", "camera", "mic", "buttons", "stick", "dpad"].includes(kind);
        let u = Math.min(ls.z, spec.L * 0.3), v = Math.min(side ? ls.y : ls.x, (side ? spec.Ht : spec.Wd) * 0.32);
        let t = THREE.MathUtils.clamp(side ? ls.x : ls.y, spec.Ht * (feet ? 0.012 : 0.05), spec.Ht * (feet ? 0.03 : cap ? 0.12 : 0.22));
        if (round) u = v = Math.min(u, v);
        // small push buttons (DPI, mode, power) are a few mm across, whatever box the photo gave them
        if (/\b(dpi|cpi|mode|profile|power|reset|pairing)\b/i.test(p.name)) { u = Math.min(u, 11 * k); v = Math.min(v, 7 * k); t = Math.min(t, 3 * k); }
        if (feet) { Object.assign(mat, { roughness: 0.5, clearcoat: 0 }); mat.color.set("#d6d6db"); }
        group.add(buildCanonical(p.id, cap ? "caps" : kind, u, v, t, mat));
        group.quaternion.copy(facing(N, T));
        const out = cap ? 0.38 : feet ? 0.55 : round && kind !== "stick" && kind !== "buttons" && kind !== "dpad" ? 0.2 : 0.45;
        if (!feet) recess(surfacePatch(s, a, u * 0.56, v * 0.56), upper);
        const at = P.addScaledVector(N, t * out - t / 2);
        occupy(group, at);
        return { group, base: at.clone().applyMatrix4(toDevice) };
      }

      // click switches: real microswitches (about 13 x 6 x 6.5 mm), plunger up, a pair either side of the middle
      if (kind === "switch") {
        const pair = /switches|\bpair\b|left and right|\bl\/r\b/i.test(p.name);
        const pitch = pair ? THREE.MathUtils.clamp(ls.x - 5.8 * k, spec.Wd * 0.35, spec.Wd * 0.55) : 0;
        const g = new THREE.Group();
        g.userData.split = true;
        for (const side of pair ? [-0.5, 0.5] : [0]) {
          const one = buildCanonical(p.id, "switch", 12.8 * k, 5.8 * k, 6.5 * k, mat);
          one.position.y = side * pitch; // its v axis runs across the body
          g.add(one);
        }
        g.quaternion.copy(facing(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)));
        const fit = fitInside(pointsOf(g), boxesOf(g), lp0);
        g.scale.setScalar(fit.scale);
        return { group: g, base: fit.pos.applyMatrix4(toDevice) };
      }

      // everything else is inside: fitted so that no vertex reaches the shell or another part
      const g = buildPart(p.id, kind, [dev.x, dev.y, dev.z], mat);
      const fit = fitInside(pointsOf(g), boxesOf(g), lp0);
      g.scale.setScalar(fit.scale);
      return { group: g, base: fit.pos.applyMatrix4(toDevice) };
    };
    const items: Item[] = [];
    const pickables: THREE.Object3D[] = [];
    const parts = teardown.parts;
    // layer order along the thin axis, back to front
    const coordOf = (p: (typeof parts)[number]) => (thinAxis === 0 ? p.x : thinAxis === 1 ? p.y : p.z);
    const order = parts.map((p, i) => ({ i, c: coordOf(p) })).sort((a, b) => a.c - b.c || a.i - b.i).map((o) => o.i);
    const rank = new Map(order.map((i, r) => [i, r]));
    const gap = maxDim * 0.17;
    const hasShell = parts.some((p) => /shell|housing|case|casing|cover|enclosure|body|lid|base/i.test(p.name));
    let usedTop = false, usedBottom = false;
    const device = `${teardown.name} ${teardown.category}`;
    const kinds = parts.map((p) => kindOf(p.name, p.material, teardown.body_shape, device));
    const mats = parts.map((p, i) => baseMaterial(kinds[i] === "shell-dome" ? "shell" : kinds[i], p.material));
    // shells on a shaped device are cut from the body itself, so they match its real shape
    const roles = parts.map((p, i): "top" | "bottom" | null => {
      if (!((shaped || real) && (kinds[i] === "shell" || kinds[i] === "shell-dome"))) return null;
      const r = /base|bottom|under|rear|back|lower/i.test(p.name) ? "bottom" : "top";
      if (r === "top" ? usedTop : usedBottom) return null;
      if (r === "top") usedTop = true; else usedBottom = true;
      return r;
    });
    // a shaped body: controls first (they reach into the cavity), then inside parts biggest first, each kept clear of the rest
    const placed = new Map<number, { group: THREE.Group; base: THREE.Vector3 }>();
    if (shaped) {
      const vol = (q: TPart) => q.w * q.h * q.d;
      parts.map((_, i) => i).filter((i) => !roles[i])
        .sort((a, b) => Number(parts[a].where !== "visible") - Number(parts[b].where !== "visible") || vol(parts[b]) - vol(parts[a]))
        .forEach((i) => placed.set(i, placeOnBody(parts[i], kinds[i], mats[i])));
    }

    parts.forEach((p, i) => {
      const kind = kinds[i], mat = mats[i], role = roles[i];
      let group: THREE.Group;
      let base: THREE.Vector3;
      if (role) {
        mat.side = THREE.DoubleSide;
        if (!real) softTouch(mat);
        const geo = real ? real[role] : shellGeometry(spec, role, wall).applyMatrix4(toDevice);
        if (real && realMesh?.map && geo.attributes.uv) { mat.map = realMesh.map; mat.color.set("#ffffff"); }
        const mesh = new THREE.Mesh(geo, mat);
        mesh.userData.id = p.id; mesh.castShadow = true; mesh.receiveShadow = true;
        if (real) mesh.userData.hullOnly = true; // scanned surfaces: silhouette only, edge lines would be noise
        group = new THREE.Group();
        group.add(mesh);
        if (role === "top" && real) topShellGroup = group;
        else if (role === "top") {
          group.add(new THREE.Line(seamGeometry(spec).applyMatrix4(toDevice), new THREE.LineBasicMaterial({ color: 0x0a0a0c })));
          topShellGroup = group;
        }
        else bottomShellGroup = group;
        base = new THREE.Vector3();
      } else if (shaped) {
        ({ group, base } = placed.get(i)!);
      } else {
        // fit the part inside the body: shrink it if it's too big, keep it within the outline,
        // and put visible top parts (wheel, buttons, lens) on the surface so they poke through
        const size: [number, number, number] = [Math.max(0.12, p.w * W), Math.max(0.12, p.h * H), Math.max(0.08, p.d * D)];
        const lp = new THREE.Vector3(p.x * W, p.y * H, p.z * D).applyMatrix4(toLoft);
        const ls = { x: size[widAxis], y: size[thinAxis], z: size[lenAxis] };
        const sAt = (z: number) => Math.min(0.97, Math.max(0.03, z / spec.L + 0.5));
        let st = sAt(lp.z);
        const hw0 = body.halfW(st) * 0.88;
        const room0 = body.topY(st, 0) - body.bottomY(st, 0);
        const surface = SURFACE_KINDS.includes(kind) && p.where === "visible" && lp.y > 0;
        let scale = 1;
        if (ls.x > hw0 * 2) scale = Math.min(scale, (hw0 * 2) / ls.x);
        if (ls.z > spec.L * 0.9) scale = Math.min(scale, (spec.L * 0.9) / ls.z);
        if (!surface && ls.y > room0 * 0.85) scale = Math.min(scale, (room0 * 0.85) / ls.y);
        scale = Math.max(0.12, scale);
        const sx = (ls.x * scale) / 2, sy = (ls.y * scale) / 2, sz = (ls.z * scale) / 2;
        lp.z = THREE.MathUtils.clamp(lp.z, -spec.L * 0.47 + sz, spec.L * 0.47 - sz);
        st = sAt(lp.z);
        const hw = body.halfW(st) * 0.88;
        lp.x = hw > sx ? THREE.MathUtils.clamp(lp.x, -hw + sx, hw - sx) : 0;
        const xf = lp.x / Math.max(0.01, body.halfW(st));
        const top = body.topY(st, xf), bot = body.bottomY(st, xf);
        if (surface && real) lp.y = top - sy * 0.35; // the real surface: no estimated recess
        else if (surface) {
          lp.y = top - sy * 0.35; // sits in the shell, top showing
          // a dark recess in the shell around it, so it reads as poking through a hole
          const sock = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, maxDim * 0.006, 40), socketMat);
          sock.scale.set(Math.max(sx, maxDim * 0.015) * 1.12, 1, Math.max(sz, maxDim * 0.015) * 1.12);
          sock.position.set(lp.x, top + maxDim * 0.002, lp.z);
          sock.updateMatrix();
          sock.geometry.applyMatrix4(sock.matrix);
          sock.position.set(0, 0, 0); sock.scale.set(1, 1, 1); sock.updateMatrix();
          sock.geometry.applyMatrix4(toDevice);
          sock.userData.noOutline = true;
          sockets.push({ mesh: sock, top: true });
        }
        else lp.y = top - sy > bot + sy ? THREE.MathUtils.clamp(lp.y, bot + sy, top - sy) : (top + bot) / 2;
        base = lp.applyMatrix4(toDevice);
        group = buildPart(p.id, kind, [size[0] * scale, size[1] * scale, size[2] * scale], mat);
      }
      group.position.copy(base);
      scene.add(group);
      group.traverse((o) => { if ((o as THREE.Mesh).isMesh) pickables.push(o); });
      const outlines = addOutlines(group, maxDim * 0.0035);

      // exploded offset: layer position along the thin axis, plus a little outward drift
      const offset = new THREE.Vector3();
      const span = (parts.length - 1) / 2;
      const layer = role === "top" ? (span + 1.3) * gap : role === "bottom" ? -(span + 1.3) * gap : ((rank.get(i) ?? 0) - span) * gap;
      offset.setComponent(thinAxis, layer);
      const drift = base.clone().multiplyScalar(0.35);
      drift.setComponent(thinAxis, 0);
      offset.add(drift);

      // collect every material in the part so fate tint / selection can light it up
      const tinted: Tinted[] = [];
      const seen = new Set<THREE.Material>();
      group.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (!m || seen.has(m) || !("emissive" in m)) return;
        seen.add(m);
        const mm = m as THREE.MeshStandardMaterial;
        mm.transparent = true;
        mm.emissive = new THREE.Color(FATE[p.fate].color);
        mm.emissiveIntensity = 0.02;
        tinted.push({ mat: mm, base: mm.color.clone() });
      });

      const label = document.createElement("div");
      label.className = "part-label";
      label.style.setProperty("--c", FATE[p.fate].color);
      label.innerHTML = `<span class="pl-dot"></span><span class="pl-text">${p.name.replace(/</g, "&lt;")}</span>`;
      labels.current!.appendChild(label);
      items.push({ id: p.id, fate: p.fate, group, base, offset, label, tinted, outlines, shell: role });
    });

    // recesses move with their shell; without one they sit on the ghost body or the fixed base
    const shellGroup = topShellGroup as THREE.Group | null; // set inside the loop above
    const baseGroup = bottomShellGroup as THREE.Group | null;
    for (const { mesh, top } of sockets) ((top ? shellGroup : baseGroup) ?? scene).add(mesh);
    const looseSockets = sockets.filter(({ top }) => !(top ? shellGroup : baseGroup)).map(({ mesh }) => mesh);

    // a one-piece shell from Gemini: keep a base under it so the device isn't open underneath
    if (shaped && !real && usedTop && !usedBottom) {
      const bm = baseMaterial("shell", "ABS plastic");
      softTouch(bm);
      bm.side = THREE.DoubleSide;
      const baseMesh = new THREE.Mesh(shellGeometry(spec, "bottom", wall).applyMatrix4(toDevice), bm);
      baseMesh.castShadow = baseMesh.receiveShadow = true;
      baseMesh.raycast = () => {};
      scene.add(baseMesh);
    }

    // a mouse's top shell: the left/right button split and the line where the buttons end
    if (shellGroup && !real && /mouse/i.test(teardown.name)) {
      // the buttons are at the wheel's end; with no wheel, at the lower end (a mouse slopes down to its nose)
      const pr = spec.profile;
      const frontAt0 = wheelSlot && Math.abs(wheelSlot.s - 0.5) > 0.04 ? wheelSlot.s < 0.5
        : pr[0] !== pr[pr.length - 1] ? pr[0] < pr[pr.length - 1] : spec.outline[0] <= spec.outline[spec.outline.length - 1];
      const sFront = frontAt0 ? 0.04 : 0.96, sEnd = frontAt0 ? 0.42 : 0.58;
      const groove = new THREE.MeshStandardMaterial({ color: "#0b0b0d", roughness: 0.6 });
      const onTop = (st: number, xf: number) => new THREE.Vector3(xf * body.halfW(st), body.topY(st, xf) + maxDim * 0.0015, (st - 0.5) * spec.L);
      // the left/right split runs up to the wheel's slot and on from it, never across the wheel
      const lo = Math.min(sFront, sEnd), hi = Math.max(sFront, sEnd);
      const runs: [number, number][] = wheelSlot && wheelSlot.s > lo && wheelSlot.s < hi
        ? [[lo, wheelSlot.s - wheelSlot.half], [wheelSlot.s + wheelSlot.half, hi]] : [[lo, hi]];
      const lines = runs.filter(([a, b]) => b - a > 0.015).map(([a, b]) => Array.from({ length: 16 }, (_, i) => onTop(a + ((b - a) * i) / 15, 0)));
      lines.push(Array.from({ length: 24 }, (_, i) => onTop(sEnd, -0.78 + (1.56 * i) / 23)));
      for (const pts of lines) {
        const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, maxDim * 0.0028, 6).applyMatrix4(toDevice);
        const m = new THREE.Mesh(g, groove); m.userData.noOutline = true;
        shellGroup.add(m);
      }
    }

    // the body when Gemini gave no outer shell: a scanned or shaped body is solid when assembled and fades as
    // it explodes (a see-through body made the device look like a toy); a plain box is only a faint ghost
    let ghost: THREE.Mesh | null = null;
    const solidGhost = !!real || shaped;
    if (real ? !usedTop && !usedBottom : shaped ? !usedTop : !hasShell) {
      let gm: THREE.MeshPhysicalMaterial;
      if (real) gm = new THREE.MeshPhysicalMaterial({ color: realMesh?.map ? "#ffffff" : "#2a2a30", map: realMesh?.map ?? null, roughness: 0.42, clearcoat: 0.4, transparent: true, side: THREE.DoubleSide });
      else if (shaped) { gm = baseMaterial("shell", "ABS plastic"); softTouch(gm); Object.assign(gm, { transparent: true, side: THREE.DoubleSide }); }
      else gm = new THREE.MeshPhysicalMaterial({ color: "#1c1c22", roughness: 0.2, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
      // a base from Gemini already closes the bottom: the ghost is only the top then
      ghost = new THREE.Mesh(real ? real.full : bodyGeometry(spec, usedBottom ? "top" : "full").applyMatrix4(toDevice), gm);
      ghost.castShadow = solidGhost;
      ghost.raycast = () => {};
      scene.add(ghost);
    }

    // post-processing: a soft bloom on glowing parts, filmic output, then SMAA for clean edges.
    // (Screen-space ambient occlusion was tried and dropped: it smeared dark bands between exploded parts.)
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(Math.max(1, el.clientWidth), Math.max(1, el.clientHeight)), 0.28, 0.55, 0.86);
    composer.addPass(bloom);
    composer.addPass(new OutputPass());
    const smaa = new SMAAPass(Math.max(1, el.clientWidth), Math.max(1, el.clientHeight));
    composer.addPass(smaa);

    const size = () => {
      const cw = Math.max(1, el.clientWidth), ch = Math.max(1, el.clientHeight);
      renderer.setSize(cw, ch, false);
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(cw, ch);
      camera.aspect = cw / ch;
      camera.updateProjectionMatrix();
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(el);

    // hover + click
    const ray = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let hovered: string | null = null;
    let down = { x: 0, y: 0 };
    const hit = (e: PointerEvent) => {
      const r = renderer.domElement.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const vis = pickables.filter((m) => { const it = items.find((x) => x.id === m.userData.id); return !!it && live.current.show[it.fate]; });
      return (ray.intersectObjects(vis, false)[0]?.object.userData.id as string) ?? null;
    };
    const onMove = (e: PointerEvent) => { hovered = hit(e); renderer.domElement.style.cursor = hovered ? "pointer" : "grab"; };
    const onDown = (e: PointerEvent) => (down = { x: e.clientX, y: e.clientY });
    const onUp = (e: PointerEvent) => { if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) live.current.onPick(hit(e)); };
    renderer.domElement.addEventListener("pointermove", onMove);
    renderer.domElement.addEventListener("pointerdown", onDown);
    renderer.domElement.addEventListener("pointerup", onUp);

    let e = live.current.explode, raf = 0, codedNow: boolean | null = null;
    const personal = new Map<string, number>(); // per-part explode, eased
    const tmp = new THREE.Vector3();
    const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    const staged = (it: Item, v: number) => (v >= 1 ? v : it.shell ? smooth(0, 0.45, v) : smooth(0.3, 1, v));
    const loop = () => {
      const { explode, selected, show, coded = false, focusIds, removedIds } = live.current;
      const guided = !!focusIds;
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 380);
      e += (explode - e) * 0.08;
      if (ghost) {
        const gm = ghost.material as THREE.MeshPhysicalMaterial;
        gm.opacity = solidGhost ? Math.max(0.08, 1 - e * 1.8) : 0.12 * (1 - e);
        if (shaped && !real && (selected !== null || guided)) gm.opacity = Math.min(gm.opacity, 0.25); // let the chosen part show
        gm.depthWrite = gm.opacity > 0.9;
        for (const m of looseSockets) m.visible = !shaped || !!real || gm.opacity > 0.3; // recesses go with the body
      }

      // "colour by fate": repaint once when the toggle changes
      if (codedNow !== coded) {
        codedNow = coded;
        for (const it of items) for (const t of it.tinted) t.mat.color.copy(coded ? t.base.clone().lerp(new THREE.Color(FATE[it.fate].color), 0.85) : t.base);
      }

      const cw = el.clientWidth, ch = el.clientHeight;
      for (const it of items) {
        const isStep = !!focusIds?.includes(it.id);
        const isGone = !!removedIds?.includes(it.id);
        const target = !guided ? e : isGone ? 1.7 : isStep ? 0.75 : explode;
        const cur = personal.get(it.id) ?? target;
        const next = cur + (target - cur) * 0.08;
        personal.set(it.id, next);
        it.group.position.copy(it.base).addScaledVector(it.offset, staged(it, guided ? next : e));
        const on = show[it.fate];
        const focus = selected === it.id || hovered === it.id || isStep;
        const dim = !on || (guided ? isGone || (!isStep && (focusIds?.length ?? 0) > 0) : selected !== null && !focus);
        for (const t of it.tinted) {
          t.mat.opacity = !on ? 0.06 : guided && isGone ? 0.14 : dim ? 0.3 : 1;
          t.mat.depthWrite = on && !dim;
          t.mat.emissiveIntensity = isStep ? 0.35 + 0.45 * pulse : focus ? 0.55 : coded ? 0.18 : 0.02;
        }
        const lineK = !on ? 0 : (guided && isGone) || dim ? 0.25 : 1;
        it.outlines.edge.opacity = 0.32 * lineK;
        it.outlines.hull.uniforms.opacity.value = 0.9 * lineK;
        tmp.copy(it.group.position).project(camera);
        const visible = on && tmp.z < 1 && (guided ? isStep || hovered === it.id : e > 0.25 || focus);
        it.label.style.opacity = visible ? String(focus ? 1 : Math.min(1, (e - 0.25) * 2.5) * (dim ? 0.35 : 0.9)) : "0";
        it.label.dataset.focus = String(focus);
        if (visible) it.label.style.transform = `translate(${((tmp.x * 0.5 + 0.5) * cw).toFixed(1)}px, ${((-tmp.y * 0.5 + 0.5) * ch).toFixed(1)}px)`;
      }
      controls.update();
      composer.render();
      raf = requestAnimationFrame(loop);
    };
    loop();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener("pointermove", onMove);
      renderer.domElement.removeEventListener("pointerdown", onDown);
      renderer.domElement.removeEventListener("pointerup", onUp);
      items.forEach((it) => it.label.remove());
      if (live.current.controlsRef) live.current.controlsRef.current = null;
      controls.dispose();
      pmrem.dispose();
      bloom.dispose();
      composer.dispose();
      bgTex.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, [props.teardown, props.mesh]);

  return (
    <div className="relative h-full w-full">
      <div ref={host} className="absolute inset-0 cursor-grab active:cursor-grabbing" />
      <div ref={labels} className="pointer-events-none absolute inset-0 overflow-hidden" />
    </div>
  );
}
