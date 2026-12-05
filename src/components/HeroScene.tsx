import { useEffect, useRef, type MutableRefObject } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { applyEnvScale, instantiate, loadModel, MODELS } from "./deviceModels";

/*
  Scroll-driven teardown of the real Blender models (public/models). progress 0→1:
  0.00-0.18 the device turns in · 0.18-0.42 it comes apart, parts get labels
  0.42-0.68 parts are tested one by one · 0.68-1 it reassembles inside a copper housing and goes to work.
*/

export type HeroDevice = "phone" | "mouse";

const CU = new THREE.Color("#f0743e");
const MM = 0.1; // the models are in millimetres; the scene works in centimetres
const sstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

type Tone = "ok" | "warn" | "muted" | "cu";
interface Spec { label?: string; status?: string; tone?: Tone; off: [number, number, number] }

/** What each model node is called on the landing, what happens to it, and where it flies when the device opens. */
const SPECS: Record<HeroDevice, Record<string, Spec>> = {
  phone: {
    display: { label: "Screen", status: "reuse", tone: "ok", off: [1.0, 0.6, 6.4] },
    mid_frame: { label: "Aluminium frame", status: "recycle", tone: "cu", off: [0.5, 0.3, 3.2] },
    battery: { label: "Battery", status: "hazardous", tone: "warn", off: [0, -0.8, 0] },
    logic_board: { label: "Logic board", status: "recycle", tone: "cu", off: [-0.3, 1.4, -1.6] },
    loudspeaker: { label: "Speaker", status: "reuse", tone: "ok", off: [0.6, -1.8, 0.4] },
    microphone: { off: [-0.6, -1.8, 0.4] },
    rear_camera: { label: "Camera", status: "reuse", tone: "ok", off: [-0.8, 1.2, -3.6] },
    back_cover: { label: "Back glass", status: "recycle", tone: "cu", off: [-1.0, -0.3, -6.4] },
  },
  mouse: {
    shell: { label: "Top shell", status: "recycle", tone: "cu", off: [0, 7.6, 0] },
    scroll_wheel: { label: "Scroll wheel", status: "reuse", tone: "ok", off: [0, 5.0, 0.6] },
    micro_switches: { label: "Switches", status: "reuse", tone: "ok", off: [0, 3.5, 1.4] },
    controller_board: { label: "Controller board", status: "reuse", tone: "ok", off: [0, 2.0, 0] },
    optical_sensor: { label: "Optical sensor", status: "reuse", tone: "ok", off: [0, 0.6, -1.6] },
    usb_cable: { label: "USB cable", status: "recycle", tone: "cu", off: [-2.4, -0.4, 3.0] },
    base_plate: { label: "Base plate", status: "recycle", tone: "cu", off: [0, -2.0, -0.6] },
  },
};

function screenTexture() {
  const c = document.createElement("canvas");
  c.width = 360; c.height = 740;
  const g = c.getContext("2d")!;
  const grd = g.createLinearGradient(0, 0, 0, 740);
  grd.addColorStop(0, "#121214"); grd.addColorStop(1, "#171717");
  g.fillStyle = grd; g.fillRect(0, 0, 360, 740);
  g.fillStyle = "rgba(236,236,236,.45)"; g.font = "500 22px Inter, system-ui, -apple-system, sans-serif"; g.fillText("ReCircuit scan", 32, 92);
  g.fillStyle = "#f0743e"; g.beginPath(); g.arc(320, 84, 7, 0, Math.PI * 2); g.fill();
  g.fillStyle = "#ececec"; g.font = "600 46px Inter, system-ui, -apple-system, sans-serif";
  g.fillText("Android", 30, 190); g.fillText("smartphone", 30, 246);
  g.fillStyle = "rgba(236,236,236,.45)"; g.font = "400 20px Inter, system-ui, -apple-system, sans-serif"; g.fillText("identified · 90% sure", 32, 286);
  ([["4", "reuse", "#4ade80"], ["3", "recycle", "#f0743e"], ["1", "hazardous", "#facc15"]] as const).forEach(([n, l, col], i) => {
    const y = 380 + i * 100;
    g.fillStyle = col; g.font = "600 58px Inter, system-ui, -apple-system, sans-serif"; g.fillText(n, 32, y + 40);
    g.fillStyle = "rgba(236,236,236,.7)"; g.font = "400 24px Inter, system-ui, -apple-system, sans-serif"; g.fillText(l, 90, y + 34);
    g.fillStyle = "rgba(236,236,236,.08)"; g.fillRect(32, y + 62, 296, 1);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

interface Part { obj: THREE.Object3D; base: THREE.Vector3; off: THREE.Vector3; label?: string; status?: string; tone?: Tone; anchor: THREE.Vector3; el?: HTMLDivElement }
interface Rig { g: THREE.Group; parts: Part[]; housing?: { grp: THREE.Group; lines: THREE.LineSegments; shell: THREE.Mesh } }

export function HeroScene({ progress, device }: { progress: MutableRefObject<number>; device: HeroDevice }) {
  const host = useRef<HTMLDivElement>(null);
  const labelsHost = useRef<HTMLDivElement>(null);
  const devRef = useRef(device);
  devRef.current = device;

  useEffect(() => {
    const el = host.current!;
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.85;
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
    camera.position.set(0, 0, 46);

    const key = new THREE.DirectionalLight(0xffffff, 1.5); key.position.set(6, 10, 12); scene.add(key);
    const rim = new THREE.PointLight(CU, 160, 60); rim.position.set(-10, 4, -8); scene.add(rim);
    const fill = new THREE.PointLight(0x8899ff, 40, 60); fill.position.set(10, -8, 6); scene.add(fill);

    const pivot = new THREE.Group();
    scene.add(pivot);
    const screenTex = screenTexture();
    const lh = labelsHost.current!;
    const rigs: Partial<Record<HeroDevice, Rig>> = {};
    let dead = false;

    // the copper housing that appears in the last stage
    const housing = (size: THREE.Vector3, center: THREE.Vector3) => {
      const grp = new THREE.Group();
      const box = new THREE.BoxGeometry(size.x + 0.8, size.y + 0.8, size.z + 0.8);
      const lines = new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color: CU, transparent: true, opacity: 0 }));
      const shell = new THREE.Mesh(box, new THREE.MeshPhysicalMaterial({ color: CU, transparent: true, opacity: 0, roughness: 0.2, metalness: 0.6, depthWrite: false, side: THREE.BackSide }));
      grp.add(lines, shell);
      grp.position.copy(center);
      return { grp, lines, shell };
    };

    const build = (key: HeroDevice) => loadModel(MODELS[key]).then((loaded) => {
      if (dead) return;
      const g = new THREE.Group();
      const parts: Part[] = [];
      const box = new THREE.Box3();
      for (const n of loaded.nodes) {
        const spec = SPECS[key][n.name] ?? { off: [0, 0, 0] as [number, number, number] };
        const inner = instantiate(n.obj);
        inner.position.set(0, 0, 0);
        inner.scale.multiplyScalar(MM);
        if (key === "phone") inner.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (!mesh.isMesh) return;
          for (const m of (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.MeshStandardMaterial[]) {
            if (!m.name.startsWith("screen")) continue;
            m.map = screenTex; m.emissiveMap = screenTex; m.emissive.set("#ffffff"); m.emissiveIntensity = 0.75; m.needsUpdate = true;
          }
        });
        applyEnvScale(inner, scene.environment);
        const wrap = new THREE.Group();
        wrap.add(inner);
        wrap.position.copy(n.obj.position).multiplyScalar(MM);
        g.add(wrap);
        box.setFromObject(inner);
        const anchor = new THREE.Vector3(box.max.x * 0.92, (box.min.y + box.max.y) / 2 + (box.max.y - box.min.y) * 0.18, box.max.z);
        const part: Part = { obj: wrap, base: wrap.position.clone(), off: new THREE.Vector3(...spec.off), label: spec.label, status: spec.status, tone: spec.tone, anchor };
        if (spec.label) {
          const d = document.createElement("div");
          d.className = "hero-label";
          d.innerHTML = `<span class="hl-dot"></span><span class="hl-line"></span><span class="hl-text"><b>${spec.label}</b><i data-tone="pending">identifying…</i></span>`;
          d.style.opacity = "0";
          lh.appendChild(d);
          part.el = d;
        }
        parts.push(part);
      }
      // test order: top of the list first, so labels resolve front to back
      parts.sort((a, b) => Object.keys(SPECS[key]).indexOf(a.obj.children[0].name) - Object.keys(SPECS[key]).indexOf(b.obj.children[0].name));
      const whole = new THREE.Box3().setFromObject(g);
      const h = housing(whole.getSize(new THREE.Vector3()), whole.getCenter(new THREE.Vector3()));
      g.add(h.grp);
      if (key === "mouse") { g.rotation.x = 0.35; g.position.y = -1.2; }
      g.visible = false;
      pivot.add(g);
      rigs[key] = { g, parts, housing: h };
    });
    build("phone").catch(() => {});
    build("mouse").catch(() => {});

    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    const onMove = (e: PointerEvent) => { pointer.tx = (e.clientX / window.innerWidth) * 2 - 1; pointer.ty = (e.clientY / window.innerHeight) * 2 - 1; };
    window.addEventListener("pointermove", onMove);

    let lw = 1, lhgt = 1; // label layer size, read on resize only (reading it every frame forces layout)
    const size = () => {
      const w = el.clientWidth, h = el.clientHeight;
      lw = lh.clientWidth; lhgt = lh.clientHeight;
      renderer.setSize(w, h, false);
      camera.aspect = w / Math.max(1, h);
      camera.updateProjectionMatrix();
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(el);

    const show = { phone: devRef.current === "phone" ? 1 : 0, mouse: devRef.current === "mouse" ? 1 : 0 };
    let smooth = 0;
    let raf = 0;
    const tmp = new THREE.Vector3();
    const clock = new THREE.Clock();
    // only draw while the hero is on screen and the tab is visible
    let onScreen = true;
    const io = new IntersectionObserver(([en]) => { onScreen = en.isIntersecting; if (onScreen && !raf) raf = requestAnimationFrame(loop); });
    io.observe(el);
    const onVis = () => { if (!document.hidden && onScreen && !raf) raf = requestAnimationFrame(loop); };
    document.addEventListener("visibilitychange", onVis);

    const loop = () => {
      raf = 0;
      if (!onScreen || document.hidden) return; // resumes from the observers above
      const t = clock.getElapsedTime();
      smooth += (progress.current - smooth) * 0.1;
      const p = smooth;
      pointer.x += (pointer.tx - pointer.x) * 0.06;
      pointer.y += (pointer.ty - pointer.y) * 0.06;

      const explode = sstep(0.16, 0.4, p) * (1 - sstep(0.68, 0.86, p));
      const testT = (p - 0.42) / 0.24;
      const built = sstep(0.72, 0.92, p);
      const cw = lw, ch = lhgt;
      // pull back while the device is open so every part stays in frame
      camera.position.z = 46 + explode * (devRef.current === "phone" ? 13 : 9);

      // one full turn over the story, so it ends screen-forward on the scan result
      pivot.rotation.y = -0.55 + p * (Math.PI * 2 + 0.25) + pointer.x * 0.35 + Math.sin(t * 0.5) * 0.06 * (1 - explode);
      pivot.rotation.x = 0.12 + pointer.y * 0.18 + Math.sin(t * 0.7) * 0.03;
      pivot.position.y = Math.sin(t * 0.9) * 0.25;

      (["phone", "mouse"] as const).forEach((k) => {
        const rig = rigs[k];
        const target = devRef.current === k ? 1 : 0;
        show[k] += (target - show[k]) * 0.1;
        if (!rig) return;
        rig.g.visible = show[k] > 0.01;
        rig.g.scale.setScalar((0.25 + 0.75 * show[k]) * (k === "phone" ? 1 : 1.1));
        const labelled = rig.parts.filter((q) => q.label);
        for (const part of rig.parts) {
          part.obj.position.copy(part.base).addScaledVector(part.off, explode);
          const lab = part.el;
          if (!lab) continue;
          const i = labelled.indexOf(part);
          const shown = rig.g.visible && devRef.current === k ? sstep(0.26 + i * 0.025, 0.36 + i * 0.025, p) * (1 - sstep(0.7, 0.78, p)) : 0;
          lab.style.opacity = String(shown);
          if (shown < 0.01) continue;
          tmp.copy(part.anchor);
          part.obj.localToWorld(tmp);
          tmp.project(camera);
          lab.style.transform = `translate(${((tmp.x * 0.5 + 0.5) * cw).toFixed(1)}px, ${((-tmp.y * 0.5 + 0.5) * ch).toFixed(1)}px)`;
          const tested = testT > i / labelled.length;
          const tag = lab.querySelector("i")!;
          const tone = tested ? part.tone ?? "ok" : "pending";
          if (tag.dataset.tone !== tone) { tag.dataset.tone = tone; tag.textContent = tested ? part.status ?? "" : "identifying…"; }
        }
        const h = rig.housing;
        if (h) {
          (h.lines.material as THREE.LineBasicMaterial).opacity = built * 0.9;
          (h.shell.material as THREE.MeshPhysicalMaterial).opacity = built * 0.12;
          h.grp.scale.setScalar(1.25 - 0.25 * built);
        }
      });

      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    loop();

    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pointermove", onMove);
      for (const rig of Object.values(rigs)) rig?.parts.forEach((p) => p.el?.remove());
      screenTex.dispose();
      renderer.dispose();
      pmrem.dispose();
      el.removeChild(renderer.domElement);
    };
  }, [progress]);

  return (
    <div className="relative h-full w-full">
      <div ref={host} className="absolute inset-0" />
      <div ref={labelsHost} className="pointer-events-none absolute inset-0 overflow-hidden" />
    </div>
  );
}
