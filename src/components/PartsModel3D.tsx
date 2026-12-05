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
import { baseMaterial, buildPart, contactShadow, kindOf, roundedPlate } from "./parts3d";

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
}

type Tinted = { mat: THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial; base: THREE.Color };

export function PartsModel3D(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const labels = useRef<HTMLDivElement>(null);
  const live = useRef(props);
  live.current = props;

  useEffect(() => {
    const el = host.current!;
    const { teardown } = live.current;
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
    const { w, h, d } = teardown.size;
    const k = 10 / Math.max(w, h, d);
    const W = w * k, H = h * k, D = d * k;
    const maxDim = Math.max(W, H, D);
    const thinAxis = W <= H && W <= D ? 0 : H <= D ? 1 : 2; // parts separate along this axis

    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 500);
    // look across the explode axis (not down it) so the layers fan out on screen
    const view = thinAxis === 2 ? new THREE.Vector3(1.25, 0.45, 0.7) : thinAxis === 1 ? new THREE.Vector3(1, 0.32, 1.1) : new THREE.Vector3(0.6, 0.45, 1.25);
    camera.position.copy(view.normalize().multiplyScalar(maxDim * 3.1));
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

    // parts, modelled by type
    type Item = { id: string; fate: Fate; group: THREE.Group; base: THREE.Vector3; offset: THREE.Vector3; label: HTMLDivElement; tinted: Tinted[] };
    const items: Item[] = [];
    const pickables: THREE.Object3D[] = [];
    const parts = teardown.parts;
    // layer order along the thin axis, back to front
    const coordOf = (p: (typeof parts)[number]) => (thinAxis === 0 ? p.x : thinAxis === 1 ? p.y : p.z);
    const order = parts.map((p, i) => ({ i, c: coordOf(p) })).sort((a, b) => a.c - b.c || a.i - b.i).map((o) => o.i);
    const rank = new Map(order.map((i, r) => [i, r]));
    const gap = maxDim * 0.17;
    const hasShell = parts.some((p) => /shell|housing|case|casing|cover|enclosure|body|lid|base/i.test(p.name));

    parts.forEach((p, i) => {
      const size: [number, number, number] = [Math.max(0.12, p.w * W), Math.max(0.12, p.h * H), Math.max(0.08, p.d * D)];
      const kind = kindOf(p.name, p.material, teardown.body_shape);
      const mat = baseMaterial(kind, p.material);
      const group = buildPart(p.id, kind, size, mat);
      const base = new THREE.Vector3(p.x * W, p.y * H, p.z * D);
      group.position.copy(base);
      scene.add(group);
      group.traverse((o) => { if ((o as THREE.Mesh).isMesh) pickables.push(o); });

      // exploded offset: layer position along the thin axis, plus a little outward drift
      const offset = new THREE.Vector3();
      const layer = ((rank.get(i) ?? 0) - (parts.length - 1) / 2) * gap;
      offset.setComponent(thinAxis, layer);
      const drift = new THREE.Vector3(p.x * W, p.y * H, p.z * D).multiplyScalar(0.35);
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
      items.push({ id: p.id, fate: p.fate, group, base, offset, label, tinted });
    });

    // faint ghost of the body when Gemini gave no shell part
    let ghost: THREE.Mesh | null = null;
    if (!hasShell) {
      let g: THREE.BufferGeometry;
      if (teardown.body_shape === "rounded") g = new THREE.SphereGeometry(0.5, 48, 24).scale(W, H, D);
      else {
        // same canonical mapping as the part builders: thickness along the thin axis
        const [u, v, t] = thinAxis === 0 ? [D, H, W] : thinAxis === 1 ? [W, D, H] : [W, H, D];
        g = roundedPlate(u, v, t, Math.min(u, v) * 0.14);
        if (thinAxis === 0) g.rotateY(Math.PI / 2);
        if (thinAxis === 1) g.rotateX(-Math.PI / 2);
      }
      ghost = new THREE.Mesh(g, new THREE.MeshPhysicalMaterial({ color: "#1c1c22", roughness: 0.2, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide }));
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
    const loop = () => {
      const { explode, selected, show, coded = false, focusIds, removedIds } = live.current;
      const guided = !!focusIds;
      const pulse = 0.5 + 0.5 * Math.sin(performance.now() / 380);
      e += (explode - e) * 0.08;
      if (ghost) (ghost.material as THREE.MeshPhysicalMaterial).opacity = 0.12 * (1 - e);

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
        it.group.position.copy(it.base).addScaledVector(it.offset, guided ? next : e);
        const on = show[it.fate];
        const focus = selected === it.id || hovered === it.id || isStep;
        const dim = !on || (guided ? isGone || (!isStep && (focusIds?.length ?? 0) > 0) : selected !== null && !focus);
        for (const t of it.tinted) {
          t.mat.opacity = !on ? 0.06 : guided && isGone ? 0.14 : dim ? 0.3 : 1;
          t.mat.depthWrite = on && !dim;
          t.mat.emissiveIntensity = isStep ? 0.35 + 0.45 * pulse : focus ? 0.55 : coded ? 0.18 : 0.02;
        }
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
  }, [props.teardown]);

  return (
    <div className="relative h-full w-full">
      <div ref={host} className="absolute inset-0 cursor-grab active:cursor-grabbing" />
      <div ref={labels} className="pointer-events-none absolute inset-0 overflow-hidden" />
    </div>
  );
}
