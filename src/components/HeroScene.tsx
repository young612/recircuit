import { useEffect, useRef, type MutableRefObject } from "react";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/*
  Scroll-driven teardown. progress 0→1:
  0.00-0.18 the device turns in · 0.18-0.42 it comes apart, parts get labels
  0.42-0.68 parts are tested one by one · 0.68-1 it reassembles inside a copper housing and goes to work.
*/

export type HeroDevice = "phone" | "mouse";

const CU = new THREE.Color("#f0743e");
const sstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function plate(w: number, h: number, d: number, r: number) {
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const bev = Math.min(0.05, d / 3);
  const g = new THREE.ExtrudeGeometry(s, { depth: d - bev * 2, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 3, curveSegments: 12 });
  g.translate(0, 0, -(d - bev * 2) / 2);
  return g;
}

function pcbTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 512;
  const g = c.getContext("2d")!;
  g.fillStyle = "#0f1512"; g.fillRect(0, 0, 512, 512);
  g.strokeStyle = "rgba(240,116,62,.75)"; g.lineWidth = 2.2; g.lineJoin = "round";
  for (let i = 0; i < 46; i++) {
    let x = Math.round(Math.random() * 32) * 16, y = Math.round(Math.random() * 32) * 16;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      const d = Math.floor(Math.random() * 4);
      const l = 16 * (1 + Math.floor(Math.random() * 6));
      x += d === 0 ? l : d === 1 ? -l : d === 2 ? l * 0.7 : 0;
      y += d === 3 ? l : d === 2 ? l * 0.7 : 0;
      g.lineTo(x, y);
    }
    g.stroke();
    g.fillStyle = "#f0743e"; g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function screenTexture() {
  const c = document.createElement("canvas");
  c.width = 360; c.height = 740;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const draw = () => {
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
    t.needsUpdate = true;
  };
  draw();
  return { t, draw };
}

interface Part { obj: THREE.Object3D; base: THREE.Vector3; off: THREE.Vector3; label?: string; status?: string; tone?: "ok" | "warn" | "muted" | "cu"; anchor?: THREE.Vector3 }

function buildPhone(pcbTex: THREE.Texture, screen: THREE.Texture) {
  const g = new THREE.Group();
  const parts: Part[] = [];
  const add = (obj: THREE.Object3D, z: number, off: [number, number, number], label?: string, status?: string, tone?: Part["tone"], anchor?: [number, number, number]) => {
    obj.position.z = z; g.add(obj);
    parts.push({ obj, base: obj.position.clone(), off: new THREE.Vector3(...off), label, status, tone, anchor: anchor ? new THREE.Vector3(...anchor) : undefined });
  };
  // front glass + live display
  const front = new THREE.Group();
  front.add(new THREE.Mesh(plate(7.1, 14.3, 0.14, 0.95), new THREE.MeshPhysicalMaterial({ color: "#060607", roughness: 0.06, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05 })));
  const disp = new THREE.Mesh(new THREE.PlaneGeometry(6.5, 13.4), new THREE.MeshBasicMaterial({ map: screen, toneMapped: false }));
  disp.position.z = 0.08; front.add(disp);
  add(front, 0.45, [0.6, 0.4, 4.2], "Screen", "reuse", "ok", [3.2, 5, 0]);
  // mid frame
  add(new THREE.Mesh(plate(7.0, 14.2, 0.55, 0.9), new THREE.MeshStandardMaterial({ color: "#3b3b42", metalness: 0.85, roughness: 0.32 })), 0.05, [0, 0, 0]);
  // battery
  const bat = new THREE.Group();
  bat.add(new THREE.Mesh(plate(5.8, 7.6, 0.42, 0.25), new THREE.MeshStandardMaterial({ color: "#9a9aa2", metalness: 0.7, roughness: 0.42 })));
  const tab = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.6, 0.06), new THREE.MeshStandardMaterial({ color: CU, metalness: 0.9, roughness: 0.3 }));
  tab.position.set(0, 4.0, 0); bat.add(tab);
  bat.position.y = -2.3;
  add(bat, -0.4, [-0.4, -0.4, -2.6], "Battery", "hazardous", "warn", [2.9, 0, 0]);
  // logic board with camera + chips
  const board = new THREE.Group();
  board.add(new THREE.Mesh(plate(6.4, 4.6, 0.1, 0.3), new THREE.MeshStandardMaterial({ map: pcbTex, roughness: 0.55, metalness: 0.25 })));
  const chip = new THREE.MeshStandardMaterial({ color: "#121214", roughness: 0.35, metalness: 0.4 });
  [[-1.4, 0.6, 1.4, 1.1], [1.0, -0.9, 1.0, 0.8], [1.6, 1.1, 0.7, 0.7], [-1.9, -1.2, 0.9, 0.6]].forEach(([x, y, w, h]) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.22), chip); m.position.set(x, y, -0.14); board.add(m);
  });
  const cam = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.5, 40), new THREE.MeshStandardMaterial({ color: "#18181b", metalness: 0.6, roughness: 0.3 }));
  cam.rotation.x = Math.PI / 2; cam.position.set(-2.2, 1.5, -0.3); board.add(cam);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.34, 40), new THREE.MeshPhysicalMaterial({ color: "#0a0f1a", roughness: 0.02, clearcoat: 1, emissive: "#1d2a44", emissiveIntensity: 0.6 }));
  lens.rotation.y = Math.PI; lens.position.set(-2.2, 1.5, -0.56); board.add(lens);
  board.position.y = 4.4;
  add(board, -0.5, [0.5, 0.6, -5.2], "Logic board", "recycle", "cu", [3.2, 0, 0]);
  // back cover
  const back = new THREE.Group();
  back.add(new THREE.Mesh(plate(7.1, 14.3, 0.12, 0.95), new THREE.MeshPhysicalMaterial({ color: "#1b1b20", roughness: 0.28, metalness: 0.3, clearcoat: 0.8 })));
  const bump = new THREE.Mesh(plate(1.8, 1.8, 0.16, 0.5), new THREE.MeshStandardMaterial({ color: "#26262c", metalness: 0.6, roughness: 0.3 }));
  bump.position.set(-2.2, 5.9, -0.12); back.add(bump);
  add(back, -0.78, [-0.3, -0.2, -7.8], "Back cover", "recycle", "cu", [3.4, -3, 0]);
  return { g, parts, size: new THREE.Vector3(7.3, 14.5, 1.6) };
}

function buildMouse(pcbTex: THREE.Texture) {
  const g = new THREE.Group();
  const parts: Part[] = [];
  const add = (obj: THREE.Object3D, off: [number, number, number], label?: string, status?: string, tone?: Part["tone"], anchor?: [number, number, number]) => {
    g.add(obj);
    parts.push({ obj, base: obj.position.clone(), off: new THREE.Vector3(...off), label, status, tone, anchor: anchor ? new THREE.Vector3(...anchor) : undefined });
  };
  const shell = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: "#2b2b31", roughness: 0.32, metalness: 0.2, clearcoat: 0.7, side: THREE.DoubleSide }));
  shell.scale.set(3.1, 2.1, 5.8);
  add(shell, [0, 6.2, 0], "Shell", "recycle", "cu", [0, 0.6, 0]);
  const wheel = new THREE.Group();
  const wm = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 0.5, 40), new THREE.MeshStandardMaterial({ color: "#1a1a1d", roughness: 0.7 }));
  wm.rotation.z = Math.PI / 2; wheel.add(wm);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.05, 12, 48), new THREE.MeshBasicMaterial({ color: CU }));
  ring.rotation.y = Math.PI / 2; wheel.add(ring);
  wheel.position.set(0, 1.95, -2.4);
  wheel.userData.spin = true;
  add(wheel, [0, 4.0, 0], "Scroll wheel", "reuse", "ok", [1.2, 0, 0]);
  const board = new THREE.Group();
  board.add(new THREE.Mesh(plate(4.2, 6.4, 0.1, 0.4), new THREE.MeshStandardMaterial({ map: pcbTex, roughness: 0.55, metalness: 0.25 })));
  board.rotation.x = -Math.PI / 2; board.position.y = 0.5;
  add(board, [0, 2.0, 0], "Controller board", "reuse", "ok", [2.6, 0, 0]);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.3, 64), new THREE.MeshStandardMaterial({ color: "#141417", roughness: 0.6, metalness: 0.3 }));
  base.scale.set(3.1, 1, 5.8); base.position.y = 0.1;
  add(base, [0, -0.6, 0], "Base + sensor", "recycle", "cu", [3.3, 0, 0]);
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.6, -5.7), new THREE.Vector3(0, 0.7, -8), new THREE.Vector3(1.5, 0.4, -10.5), new THREE.Vector3(4.5, 0.3, -11.5)]);
  const cable = new THREE.Mesh(new THREE.TubeGeometry(curve, 60, 0.16, 10), new THREE.MeshStandardMaterial({ color: "#1a1a1d", roughness: 0.5 }));
  add(cable, [0, 0, 0]);
  g.rotation.x = 0.35;
  g.position.y = -3;
  return { g, parts, size: new THREE.Vector3(6.4, 2.6, 11.8) };
}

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
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    el.appendChild(renderer.domElement);
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);
    camera.position.set(0, 0, 46);

    const key = new THREE.DirectionalLight(0xffffff, 1.2); key.position.set(6, 10, 12); scene.add(key);
    const rim = new THREE.PointLight(CU, 140, 60); rim.position.set(-10, 4, -8); scene.add(rim);
    const fill = new THREE.PointLight(0x8899ff, 40, 60); fill.position.set(10, -8, 6); scene.add(fill);

    const pcbTex = pcbTexture();
    const scr = screenTexture();
    const phone = buildPhone(pcbTex, scr.t);
    const mouse = buildMouse(pcbTex);
    const rigs = { phone, mouse };
    const pivot = new THREE.Group();
    scene.add(pivot);
    pivot.add(phone.g, mouse.g);

    // the copper housing that appears in the last stage
    const housing = (size: THREE.Vector3) => {
      const grp = new THREE.Group();
      const box = new THREE.BoxGeometry(size.x + 0.8, size.y + 0.8, size.z + 0.8);
      const lines = new THREE.LineSegments(new THREE.EdgesGeometry(box), new THREE.LineBasicMaterial({ color: CU, transparent: true, opacity: 0 }));
      const shell = new THREE.Mesh(box, new THREE.MeshPhysicalMaterial({ color: CU, transparent: true, opacity: 0, roughness: 0.2, metalness: 0.6, depthWrite: false, side: THREE.BackSide }));
      grp.add(lines, shell);
      return { grp, lines, shell };
    };
    const hPhone = housing(phone.size); phone.g.add(hPhone.grp);
    const hMouse = housing(mouse.size); hMouse.grp.position.set(0, 1, -2.8); mouse.g.add(hMouse.grp);


    // labels, positioned in screen space every frame
    const lh = labelsHost.current!;
    const labelEls = new Map<Part, HTMLDivElement>();
    for (const rig of [phone, mouse]) for (const p of rig.parts) {
      if (!p.label) continue;
      const d = document.createElement("div");
      d.className = "hero-label";
      d.innerHTML = `<span class="hl-dot"></span><span class="hl-line"></span><span class="hl-text"><b>${p.label}</b><i data-tone="pending">identifying…</i></span>`;
      lh.appendChild(d);
      labelEls.set(p, d);
    }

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

    let show = { phone: devRef.current === "phone" ? 1 : 0, mouse: devRef.current === "mouse" ? 1 : 0 };
    let smooth = 0;
    let raf = 0;
    const tmp = new THREE.Vector3();
    const tmpA = new THREE.Vector3();
    const labelIdx = new Map<Part, number>();
    for (const rig of [phone, mouse]) rig.parts.filter((q) => q.label).forEach((q, i) => labelIdx.set(q, i));
    const spinners: THREE.Object3D[] = [];
    mouse.g.traverse((o) => { if (o.userData.spin) spinners.push(o); });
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
      const build = sstep(0.72, 0.92, p);

      // device crossfade (scale)
      (["phone", "mouse"] as const).forEach((k) => {
        const target = devRef.current === k ? 1 : 0;
        show[k] += (target - show[k]) * 0.1;
        const rig = rigs[k];
        rig.g.visible = show[k] > 0.01;
        const sc = 0.25 + 0.75 * show[k];
        rig.g.scale.setScalar(sc * (k === "phone" ? 1 : 1.1));
      });

      // one full turn over the story, so it ends screen-forward on the scan result
      pivot.rotation.y = -0.55 + p * (Math.PI * 2 + 0.25) +pointer.x * 0.35 + Math.sin(t * 0.5) * 0.06 * (1 - explode);
      pivot.rotation.x = 0.12 + pointer.y * 0.18 + Math.sin(t * 0.7) * 0.03;
      pivot.position.y = Math.sin(t * 0.9) * 0.25;

      for (const rig of [phone, mouse]) {
        rig.parts.forEach((part, i) => {
          tmp.copy(part.off).multiplyScalar(explode);
          part.obj.position.copy(part.base).add(tmp);
          const el = labelEls.get(part);
          if (!el) return;
          const visible = rig.g.visible && (rig === rigs[devRef.current]);
          const labIdx = labelIdx.get(part) ?? 0;
          const shown = visible ? sstep(0.26 + labIdx * 0.03, 0.36 + labIdx * 0.03, p) * (1 - sstep(0.7, 0.78, p)) : 0;
          el.style.opacity = String(shown);
          if (shown < 0.01) return;
          const a = part.anchor ? tmpA.copy(part.anchor) : tmpA.set(0, 0, 0);
          part.obj.localToWorld(a);
          a.project(camera);
          const x = (a.x * 0.5 + 0.5) * lw;
          const y = (-a.y * 0.5 + 0.5) * lhgt;
          el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
          const tested = testT > labIdx / 4;
          const tag = el.querySelector("i")!;
          const tone = tested ? part.tone ?? "ok" : "pending";
          if (tag.dataset.tone !== tone) { tag.dataset.tone = tone; tag.textContent = tested ? part.status ?? "" : "identifying…"; }
          void i;
        });
      }

      // wheel spins with scroll speed
      for (const o of spinners) o.rotation.x = -p * 30;

      for (const h of [hPhone, hMouse]) {
        (h.lines.material as THREE.LineBasicMaterial).opacity = build * 0.9;
        (h.shell.material as THREE.MeshPhysicalMaterial).opacity = build * 0.12;
        h.grp.scale.setScalar(1.25 - 0.25 * build);
      }

      renderer.render(scene, camera);
      raf = requestAnimationFrame(loop);
    };
    loop();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pointermove", onMove);
      labelEls.forEach((d) => d.remove());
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
