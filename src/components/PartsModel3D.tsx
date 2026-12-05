import { useEffect, useRef, type MutableRefObject } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { SMAAPass } from "three/examples/jsm/postprocessing/SMAAPass.js";
import { FATE, type Fate, type Teardown } from "../teardown";
import { baseMaterial, buildPart, contactShadow, kindOf } from "./parts3d";
import { applyEnvScale, assignNodes, loadModel, modelFor, type DeviceModel, type LoadedModel } from "./deviceModels";
import { bodyFns, bodyGeometry, DEFAULT_SHAPES, isShaped, seamGeometry, type BodySpec, type BodyStyle } from "./body3d";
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

/*
  An exploded, realistic-looking 3D teardown built from Gemini's part list. Phones and mice use the
  Blender models in public/models (see deviceModels.ts); anything else, and any part those models
  don't have, is modelled by type (screen, board, battery, lens, cable...). The parts separate in
  layers along the device's thinnest side. Fate shows as a soft tint and coloured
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
  /** move the model this fraction of the width to the right, to leave room for a panel on the left */
  shiftX?: number;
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

type Tinted = { mat: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial; base: THREE.Color; glow?: boolean };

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
    const rim = new THREE.PointLight(0xf0743e, 45, 80); rim.position.set(-10, 4, -8); scene.add(rim);
    const fill = new THREE.PointLight(0x8899ff, 35, 80); fill.position.set(10, -6, 6); scene.add(fill);

    // scale so the longest side is 10 units
    // a matched Blender model brings its own proportions (Gemini's sizes can disagree with them)
    const model = modelFor(teardown);
    const [w, h, d] = model ? model.dims : [teardown.size.w, teardown.size.h, teardown.size.d];
    const k = 10 / Math.max(w, h, d);
    const W = w * k, H = h * k, D = d * k;
    const maxDim = Math.max(W, H, D);
    const thinAxis = model?.axis ?? (W <= H && W <= D ? 0 : H <= D ? 1 : 2); // parts separate along this axis
    // a hinged lid (laptop): rests open, falls flat over the first 40% of the explode, then the parts spread
    const hinge = model?.hinge ? { pivot: new THREE.Vector3(...model.hinge.pivot).multiplyScalar(k), rest: THREE.MathUtils.degToRad(model.hinge.rest) } : null;
    const hingeAngle = (v: number) => (hinge ? hinge.rest * (1 - THREE.MathUtils.smoothstep(v, 0, 0.4)) : 0);
    const spreadOf = (v: number) => (hinge ? Math.max(0, (v - 0.3) / 0.7) : v);
    const xAxis = new THREE.Vector3(1, 0, 0);
    const hq = new THREE.Quaternion();
    /** place a piece: swing it about the hinge if it hangs on one, then push it out along its offset */
    const place = (g: THREE.Object3D, base: THREE.Vector3, offset: THREE.Vector3, hinged: boolean, v: number) => {
      g.position.copy(base);
      if (hinge && hinged) {
        hq.setFromAxisAngle(xAxis, hingeAngle(v));
        g.position.sub(hinge.pivot).applyQuaternion(hq).add(hinge.pivot);
        g.quaternion.copy(hq);
      }
      g.position.addScaledVector(offset, spreadOf(v));
    };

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

    // parts: a matched Blender model's own pieces; otherwise a body lofted from the device's outline
    // (or Modly's real mesh) with the parts fitted inside it
    type Item = {
      id: string; fate: Fate; group: THREE.Group; base: THREE.Vector3; offset: THREE.Vector3; anchor: THREE.Vector3;
      label: HTMLDivElement; tinted: Tinted[]; outlines: Outlines | null; shell: "top" | "bottom" | null; hinged: boolean; fromModel: boolean;
    };
    // outer pieces no part claimed (a laptop's deck, a case's lid): real materials, fading as the parts come out
    type Extra = { group: THREE.Object3D; base: THREE.Vector3; offset: THREE.Vector3; hinged: boolean; mats: THREE.Material[] };
    const extras: Extra[] = [];
    const items: Item[] = [];
    const pickables: THREE.Object3D[] = [];
    const ghosts: THREE.Material[] = [];
    const parts = teardown.parts;
    const coordOf = (p: (typeof parts)[number]) => (thinAxis === 0 ? p.x : thinAxis === 1 ? p.y : p.z);
    const gap = maxDim * 0.17;
    const order = parts.map((p, i) => ({ i, c: coordOf(p) })).sort((a, b) => a.c - b.c || a.i - b.i).map((o) => o.i);
    const rank = new Map(order.map((i, r) => [i, r]));
    let dead = false;
    let ghost: THREE.Mesh | null = null; // the lofted / scanned body, when no part stands for the shell
    let real: { top: THREE.BufferGeometry; bottom: THREE.BufferGeometry; full: THREE.BufferGeometry } | null = null;

    /** Fate tint and selection glow need their own copy of every material in a part. */
    const tintable = (group: THREE.Object3D, fate: Fate, clone: boolean) => {
      const tinted: Tinted[] = [];
      const copies = new Map<THREE.Material, THREE.Material>();
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const list = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        const next = list.map((m) => {
          if (!clone) return m;
          if (!copies.has(m)) copies.set(m, m.clone());
          return copies.get(m)!;
        });
        mesh.material = Array.isArray(mesh.material) ? next : next[0];
        for (const m of next) {
          if (!("emissive" in m) || tinted.some((t) => t.mat === m)) continue;
          const mm = m as THREE.MeshStandardMaterial;
          mm.transparent = true;
          // things that light up on their own (an LED, a screen) keep their glow
          const glow = mm.emissiveIntensity > 0.2 && mm.emissive.getHex() !== 0;
          if (!glow) { mm.emissive = new THREE.Color(FATE[fate].color); mm.emissiveIntensity = 0.02; }
          tinted.push({ mat: mm, base: mm.color.clone(), glow });
        }
      });
      return tinted;
    };

    type ItemOpts = { anchor?: THREE.Vector3; hinged?: boolean; shell?: "top" | "bottom" | null; fromModel?: boolean };
    const addItem = (p: (typeof parts)[number], group: THREE.Group, base: THREE.Vector3, offset: THREE.Vector3, tinted: Tinted[], o: ItemOpts = {}) => {
      group.position.copy(base);
      scene.add(group);
      group.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.userData.id = p.id; pickables.push(o); } });
      const label = document.createElement("div");
      label.className = "part-label";
      label.style.setProperty("--c", FATE[p.fate].color);
      label.innerHTML = `<span class="pl-dot"></span><span class="pl-text">${p.name.replace(/</g, "&lt;")}</span>`;
      labels.current!.appendChild(label);
      const it: Item = {
        id: p.id, fate: p.fate, group, base, offset, anchor: o.anchor ?? new THREE.Vector3(), label, tinted,
        outlines: null, shell: o.shell ?? null, hinged: !!o.hinged, fromModel: !!o.fromModel,
      };
      items.push(it);
      return it;
    };

    const procedural = (p: (typeof parts)[number]) => {
      const size: [number, number, number] = [Math.max(0.12, p.w * W), Math.max(0.12, p.h * H), Math.max(0.08, p.d * D)];
      const kind = kindOf(p.name, p.material, teardown.body_shape);
      return buildPart(p.id, kind, size, baseMaterial(kind, p.material));
    };
    const driftOf = (v: THREE.Vector3) => v.clone().multiplyScalar(0.35).setComponent(thinAxis, 0);

    const buildBody = () => {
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
      const sockets: THREE.Mesh[] = []; // dark recesses where parts poke through the top shell
      const socketMat = new THREE.MeshBasicMaterial({ color: "#050506" });
      let topShellGroup: THREE.Group | null = null;
      const hasShell = parts.some((p) => /shell|housing|case|casing|cover|enclosure|body|lid|base/i.test(p.name));
      let usedTop = false, usedBottom = false;

      const shellParts = parts.filter((p) => /^shell/.test(kindOf(p.name, p.material, teardown.body_shape))).length;
      parts.forEach((p, i) => {
        const kind = kindOf(p.name, p.material, teardown.body_shape);
        const mat = baseMaterial(kind === "shell-dome" ? "shell" : kind, p.material);

        // shells on a shaped device are cut from the body itself, so they match its real shape
        let role: "top" | "bottom" | null = null;
        if ((shaped || real) && /^shell/.test(kind)) {
          role = /base|bottom|under|rear|back|lower/i.test(p.name) ? "bottom" : "top";
          if ((role === "top" && usedTop) || (role === "bottom" && usedBottom)) role = null;
        }

        let group: THREE.Group;
        let base: THREE.Vector3;
        if (role) {
          if (role === "top") usedTop = true; else usedBottom = true;
          mat.side = THREE.DoubleSide;
          // the only shell part ("Outer Plastic Housing") is the whole body, not an open half
          const whole = shellParts === 1;
          const geo = real ? real[whole ? "full" : role] : bodyGeometry(spec, whole ? "full" : role).applyMatrix4(toDevice);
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
          base = new THREE.Vector3();
        } else {
          // fit the part inside the body: shrink it if it's too big, keep it within the outline,
          // and put visible top parts (wheel, buttons, lens) on the surface so they poke through
          const size: [number, number, number] = [Math.max(0.12, p.w * W), Math.max(0.12, p.h * H), Math.max(0.08, p.d * D)];
          const lp = new THREE.Vector3(p.x * W, p.y * H, p.z * D).applyMatrix4(toLoft);
          const ls = { x: size[widAxis], y: size[thinAxis], z: size[lenAxis] };
          const sAt = (z: number) => Math.min(0.97, Math.max(0.03, z / spec.L + 0.5));
          // parts that show through the shell (wheel, buttons, lens); switches and sensors under a shell stay inside
          const surface = SURFACE_KINDS.includes(kind) && p.where === "visible" && lp.y > 0 && !/micro.?switch|tact|sensor|internal|board/i.test(p.name);
          // fit: check the part's corners against the body along its whole length (the body narrows and thins
          // toward the ends), and shrink it step by step until every corner is inside the shell
          const margin = maxDim * 0.014; // shell wall
          const cx0 = lp.x, cy0 = lp.y;
          let scale = Math.max(0.12, Math.min(1, (spec.L * 0.92) / ls.z));
          let sx = 0, sy = 0, sz = 0;
          for (let it = 0; it < 40; it++) {
            sx = (ls.x * scale) / 2; sy = (ls.y * scale) / 2; sz = (ls.z * scale) / 2;
            lp.z = THREE.MathUtils.clamp(lp.z, -spec.L * 0.47 + sz, spec.L * 0.47 - sz);
            const zs = Array.from({ length: 7 }, (_, k) => lp.z - sz + (2 * sz * k) / 6);
            const hwMin = Math.min(...zs.map((z) => body.halfW(sAt(z)))) - margin;
            lp.x = hwMin > sx ? THREE.MathUtils.clamp(cx0, -hwMin + sx, hwMin - sx) : 0;
            let envTop = Infinity, envBot = -Infinity;
            for (const z of zs) {
              const st0 = sAt(z), hwz = Math.max(0.01, body.halfW(st0));
              for (const xx of [lp.x - sx, lp.x, lp.x + sx]) {
                const xf0 = THREE.MathUtils.clamp(xx / hwz, -1, 1);
                envTop = Math.min(envTop, body.topY(st0, xf0) - margin);
                envBot = Math.max(envBot, body.bottomY(st0, xf0) + margin);
              }
            }
            let ok: boolean;
            if (surface) {
              const stc = sAt(lp.z);
              lp.y = body.topY(stc, lp.x / Math.max(0.01, body.halfW(stc))) - sy * 0.35;
              ok = hwMin >= sx && lp.y - sy >= envBot;
            } else {
              ok = hwMin >= sx && envTop - envBot >= 2 * sy;
              lp.y = ok ? THREE.MathUtils.clamp(cy0, envBot + sy, envTop - sy) : (envTop + envBot) / 2;
            }
            if (ok || scale <= 0.12) break;
            scale = Math.max(0.12, scale * 0.9);
          }
          const st = sAt(lp.z);
          const top = body.topY(st, lp.x / Math.max(0.01, body.halfW(st)));
          if (surface && !real) {
            // a dark recess in the shell around it, so it reads as poking through a hole
            const sock = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, maxDim * 0.006, 40), socketMat);
            sock.scale.set(Math.max(sx, maxDim * 0.015) * 1.12, 1, Math.max(sz, maxDim * 0.015) * 1.12);
            sock.position.set(lp.x, top + maxDim * 0.002, lp.z);
            sock.updateMatrix();
            sock.geometry.applyMatrix4(sock.matrix);
            sock.position.set(0, 0, 0); sock.scale.set(1, 1, 1); sock.updateMatrix();
            sock.geometry.applyMatrix4(toDevice);
            sock.userData.noOutline = true;
            sockets.push(sock);
          }
          base = lp.applyMatrix4(toDevice);
          group = buildPart(p.id, kind, [size[0] * scale, size[1] * scale, size[2] * scale], mat);
        }
        // exploded offset: layer position along the thin axis, plus a little outward drift
        const offset = new THREE.Vector3();
        const span = (parts.length - 1) / 2;
        const layer = role === "top" ? (span + 1.3) * gap : role === "bottom" ? -(span + 1.3) * gap : ((rank.get(i) ?? 0) - span) * gap;
        offset.setComponent(thinAxis, layer);
        const drift = base.clone().multiplyScalar(0.35);
        drift.setComponent(thinAxis, 0);
        offset.add(drift);
        const it = addItem(p, group, base, offset, tintable(group, p.fate, false), { shell: role });
        it.outlines = addOutlines(group, maxDim * 0.0035);
      });

      // recesses move with the top shell; without a top shell they sit on the ghost body
      const shellGroup = topShellGroup as THREE.Group | null; // set inside the loop above
      for (const sock of sockets) (shellGroup ?? scene).add(sock);

      // a mouse's top shell: the left/right button split and the line where the buttons end
      if (shellGroup && !real && /mouse/i.test(teardown.name)) {
        const frontAt0 = spec.outline[0] <= spec.outline[spec.outline.length - 1]; // the narrow end holds the buttons
        const sFront = frontAt0 ? 0.04 : 0.96, sEnd = frontAt0 ? 0.42 : 0.58;
        const groove = new THREE.MeshStandardMaterial({ color: "#0b0b0d", roughness: 0.6 });
        const onTop = (st: number, xf: number) => new THREE.Vector3(xf * body.halfW(st), body.topY(st, xf) + maxDim * 0.0015, (st - 0.5) * spec.L);
        const split = Array.from({ length: 24 }, (_, i) => onTop(sFront + ((sEnd - sFront) * i) / 23, 0));
        const across = Array.from({ length: 24 }, (_, i) => onTop(sEnd, -0.78 + (1.56 * i) / 23));
        for (const pts of [split, across]) {
          const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, maxDim * 0.0028, 6).applyMatrix4(toDevice);
          const m = new THREE.Mesh(g, groove); m.userData.noOutline = true;
          shellGroup.add(m);
        }
      }

      // faint ghost of the real body when Gemini gave no outer shell
      if (real ? !usedTop && !usedBottom : shaped ? !usedTop : !hasShell) {
        const gm = real
          ? new THREE.MeshPhysicalMaterial({ color: realMesh?.map ? "#ffffff" : "#2a2a30", map: realMesh?.map ?? null, roughness: 0.42, clearcoat: 0.4, transparent: true, side: THREE.DoubleSide })
          : new THREE.MeshPhysicalMaterial({ color: "#1c1c22", roughness: 0.2, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
        ghost = new THREE.Mesh(real ? real.full : bodyGeometry(spec, "full").applyMatrix4(toDevice), gm);
        ghost.castShadow = !!real;
        ghost.raycast = () => {};
        scene.add(ghost);
      }
    };

    const buildFromModel = (model: DeviceModel, loaded: LoadedModel) => {
      const scale = new THREE.Vector3(W / model.dims[0], H / model.dims[1], D / model.dims[2]);
      const { byPart, spare } = assignNodes(parts, loaded.nodes, teardown.body_shape);
      const maxLayer = loaded.maxLayer;
      const lgap = (gap * Math.max(1, parts.length - 1) / maxLayer) * 0.8;
      const layerOffset = (layer: number) => (layer - maxLayer / 2) * lgap;
      // flat devices fan out like a staircase, so a layer never hides the one behind it
      const fanAxis = thinAxis === 1 || hinge ? -1 : 1;
      const fan = (o: THREE.Vector3, layer: number) => { if (fanAxis >= 0) o.setComponent(fanAxis, o.getComponent(fanAxis) + (layer - maxLayer / 2) * lgap * 0.42); return o; };
      const box = new THREE.Box3();
      for (const p of parts) {
        const node = byPart.get(p.id);
        if (node) {
          const inner = node.obj.clone(true);
          inner.position.set(0, 0, 0);
          inner.scale.multiply(scale);
          const group = new THREE.Group();
          group.add(inner);
          const base = node.obj.position.clone().multiply(scale);
          // its hinged partner (the display's lid cover) rides along as one assembly
          const mate = spare.find((n) => n.pair === node.name && n.hinge && node.hinge);
          if (mate) {
            spare.splice(spare.indexOf(mate), 1);
            const m2 = mate.obj.clone(true);
            m2.position.copy(mate.obj.position).multiply(scale).sub(base);
            m2.scale.multiply(scale);
            group.add(m2);
          }
          const offset = fan(driftOf(base).setComponent(thinAxis, layerOffset(node.layer)), node.layer);
          // labels sit on the part's edge rather than its centre, so stacked parts don't share a spot
          box.setFromObject(inner);
          const anchor = new THREE.Vector3(box.max.x * 0.85, box.max.y * 0.55, (box.min.z + box.max.z) / 2);
          const tinted = tintable(group, p.fate, true);
          applyEnvScale(group, scene.environment);
          addItem(p, group, base, offset, tinted, { anchor, hinged: node.hinge, fromModel: true });
        } else {
          const group = procedural(p);
          const base = new THREE.Vector3(p.x * W, p.y * H, p.z * D);
          const layer = (coordOf(p) + 0.5) * maxLayer;
          const offset = fan(driftOf(base).setComponent(thinAxis, layerOffset(layer)), layer);
          addItem(p, group, base, offset, tintable(group, p.fate, false), { fromModel: true });
        }
      }
      // an unclaimed outer shell still shows, as a ghost that fades as the parts come out
      for (const n of spare) {
        if (n.outer) {
          const g = n.obj.clone(true);
          g.scale.multiply(scale);
          const base = n.obj.position.clone().multiply(scale);
          const offset = fan(driftOf(base).setComponent(thinAxis, layerOffset(n.layer)), n.layer);
          const mats: THREE.Material[] = [];
          g.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (!mesh.isMesh) return;
            const own = (m: THREE.Material) => { const c = m.clone(); c.transparent = true; mats.push(c); return c; };
            mesh.material = Array.isArray(mesh.material) ? mesh.material.map(own) : own(mesh.material);
          });
          applyEnvScale(g, scene.environment);
          scene.add(g);
          extras.push({ group: g, base, offset, hinged: n.hinge, mats });
          continue;
        }
        if (!/shell/.test(n.kind)) continue;
        const ghost = n.obj.clone(true);
        ghost.position.copy(n.obj.position).multiply(scale);
        ghost.scale.multiply(scale);
        ghost.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          mesh.castShadow = false;
          const gm = new THREE.MeshPhysicalMaterial({ color: "#1c1c22", roughness: 0.2, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide });
          mesh.material = gm;
          ghosts.push(gm);
        });
        scene.add(ghost);
      }
    };

    if (model) {
      loadModel(model)
        .then((loaded) => { if (!dead) buildFromModel(model, loaded); })
        .catch(() => { if (!dead) buildBody(); });
    } else buildBody();

    // post-processing: a soft bloom on glowing parts, filmic output, then SMAA for clean edges.
    // (Screen-space ambient occlusion was tried and dropped: it smeared dark bands between exploded parts.)
    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(Math.max(1, el.clientWidth), Math.max(1, el.clientHeight)), 0.3, 0.55, 0.98);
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
      const sx = live.current.shiftX ?? 0;
      if (sx) camera.setViewOffset(cw, ch, -sx * cw, 0, cw, ch);
      else camera.clearViewOffset();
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
    const dolly = new THREE.Vector3();
    const centre = new THREE.Box3();
    let framed = false;
    let zoomed = 1; // auto pull-back so a wide explode stays in frame; the user's own zoom rides on top
    const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
    const staged = (it: Item, v: number) => (v >= 1 ? v : it.shell ? smooth(0, 0.45, v) : smooth(0.3, 1, v));
    const loop = () => {
      const { explode, selected, show, coded = false, focusIds, removedIds } = live.current;
      const guided = !!focusIds;
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 380);
      e += (explode - e) * 0.08;
      for (const gm of ghosts) gm.opacity = 0.12 * (1 - e);
      if (ghost) {
        const gm = ghost.material as THREE.MeshPhysicalMaterial;
        gm.opacity = real ? Math.max(0.08, 1 - e * 1.8) : 0.12 * (1 - e);
        gm.depthWrite = gm.opacity > 0.9;
      }
      const fade = 1 - THREE.MathUtils.smoothstep(e, hinge ? 0.35 : 0, hinge ? 0.75 : 0.5);
      for (const x of extras) {
        place(x.group, x.base, x.offset, x.hinged, e);
        x.group.visible = fade > 0.01;
        for (const m of x.mats) { m.opacity = fade; m.depthWrite = fade > 0.6; }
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
        if (it.fromModel) place(it.group, it.base, it.offset, it.hinged, guided ? next : e);
        else it.group.position.copy(it.base).addScaledVector(it.offset, staged(it, guided ? next : e));
        const on = show[it.fate];
        const focus = selected === it.id || hovered === it.id || isStep;
        const dim = !on || (guided ? isGone || (!isStep && (focusIds?.length ?? 0) > 0) : selected !== null && !focus);
        for (const t of it.tinted) {
          t.mat.opacity = !on ? 0.06 : guided && isGone ? 0.14 : dim ? 0.3 : 1;
          t.mat.depthWrite = on && !dim;
          if (!t.glow) t.mat.emissiveIntensity = isStep ? 0.35 + 0.45 * pulse : focus ? 0.55 : coded ? 0.18 : 0.02;
        }
        if (it.outlines) {
          const lineK = !on ? 0 : (guided && isGone) || dim ? 0.25 : 1;
          it.outlines.edge.opacity = 0.32 * lineK;
          it.outlines.hull.uniforms.opacity.value = 0.9 * lineK;
        }
        tmp.copy(it.anchor).applyQuaternion(it.group.quaternion).add(it.group.position).project(camera);
        const visible = on && tmp.z < 1 && (guided ? isStep || hovered === it.id : e > 0.25 || focus);
        it.label.style.opacity = visible ? String(focus ? 1 : Math.min(1, (e - 0.25) * 2.5) * (dim ? 0.35 : 0.9)) : "0";
        it.label.dataset.focus = String(focus);
        if (visible) it.label.style.transform = `translate(${((tmp.x * 0.5 + 0.5) * cw).toFixed(1)}px, ${((-tmp.y * 0.5 + 0.5) * ch).toFixed(1)}px)`;
      }
      let spread = guided ? 0 : e;
      if (guided) for (const v of personal.values()) spread = Math.max(spread, v);
      const want = 1 + 0.32 * Math.min(spread, 1.7);
      const z = zoomed + (want - zoomed) * 0.06;
      if (Math.abs(z - zoomed) > 1e-4) {
        dolly.copy(camera.position).sub(controls.target).multiplyScalar(z / zoomed);
        camera.position.copy(controls.target).add(dolly);
        zoomed = z;
      }
      if (hinge && items.length) {
        // keep the whole laptop centred while the lid swings and the parts spread
        centre.makeEmpty();
        for (const it of items) centre.expandByObject(it.group);
        centre.getCenter(tmp);
        tmp.sub(controls.target).multiplyScalar(framed ? 0.06 : 1);
        controls.target.add(tmp);
        camera.position.add(tmp);
        framed = true;
      }
      controls.update();
      composer.render();
      raf = requestAnimationFrame(loop);
    };
    loop();

    return () => {
      dead = true;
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
