import * as THREE from "three";

/*
  Realistic-looking procedural parts. Gemini only tells us a part's name, material, size and position;
  we pick a builder from the name (screen, board, battery, lens, speaker, cable...) and model it in the
  same style as the home-page phone: rounded extrusions, chips on boards, glass, brushed metal.

  Every builder works in a canonical frame: width u along x, height v along y, thickness t along z.
  The caller rotates the group so z lines up with the part's thinnest real axis.
*/

export type PartKind =
  | "screen" | "battery" | "board" | "camera" | "speaker" | "mic" | "motor" | "fan" | "switch"
  | "cable" | "port" | "wheel" | "shell-dome" | "shell" | "frame" | "antenna" | "capacitor"
  | "heatsink" | "keys" | "lens" | "generic";

const has = (s: string, ...w: string[]) => w.some((x) => s.includes(x));

export function kindOf(name: string, material: string, bodyShape: string): PartKind {
  const n = name.toLowerCase();
  const m = material.toLowerCase();
  if (has(n, "battery", "cell pack")) return "battery";
  if (has(n, "display", "screen", "lcd", "oled", "touch glass", "touchscreen", "monitor panel")) return "screen";
  if (has(n, "cable", "cord", "wire", "lead")) return "cable";
  if (has(n, "wheel", "encoder", "knob", "dial")) return "wheel";
  if (has(n, "camera", "webcam")) return "camera";
  if (has(n, "lens", "prism", "optical sensor", "optical")) return "lens";
  if (has(n, "speaker", "earpiece", "buzzer", "driver")) return "speaker";
  if (has(n, "microphone", "mic")) return "mic";
  if (has(n, "fan", "blower")) return "fan";
  if (has(n, "motor", "vibrat", "haptic")) return "motor";
  if (has(n, "switch", "button", "trigger")) return "switch";
  if (has(n, "keyboard", "keycap", "keys", "keypad")) return "keys";
  if (has(n, "port", "connector", "jack", "socket", "usb-c", "usb c", "charging")) return "port";
  if (has(n, "antenna", "coil", "nfc")) return "antenna";
  if (has(n, "capacitor")) return "capacitor";
  if (has(n, "heatsink", "heat sink", "cooler")) return "heatsink";
  if (has(n, "board", "pcb", "motherboard", "logic", "controller", "chip", "processor", "module")) return "board";
  if (has(n, "frame", "chassis", "bracket", "midframe", "mid-frame")) return "frame";
  if (has(n, "shell", "housing", "case", "casing", "cover", "enclosure", "body", "lid", "base", "bezel")) {
    return bodyShape === "rounded" && !has(n, "base", "bottom") ? "shell-dome" : "shell";
  }
  if (has(m, "pcb", "fr4")) return "board";
  return "generic";
}

/* ---------- shared geometry and textures ---------- */

export function roundedPlate(w: number, h: number, d: number, r: number) {
  const rr = Math.max(0.01, Math.min(r, w / 2 - 0.001, h / 2 - 0.001));
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + rr, y); s.lineTo(x + w - rr, y); s.quadraticCurveTo(x + w, y, x + w, y + rr);
  s.lineTo(x + w, y + h - rr); s.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  s.lineTo(x + rr, y + h); s.quadraticCurveTo(x, y + h, x, y + h - rr);
  s.lineTo(x, y + rr); s.quadraticCurveTo(x, y, x + rr, y);
  const bev = Math.min(0.06, d / 3, rr / 2);
  const depth = Math.max(0.005, d - bev * 2);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 3, curveSegments: 14 });
  g.translate(0, 0, -depth / 2);
  g.computeVertexNormals();
  return g;
}

const texCache = new Map<string, THREE.Texture>();
function canvasTex(key: string, size: number, paint: (g: CanvasRenderingContext2D, s: number) => void, repeat = 1) {
  const hit = texCache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  paint(c.getContext("2d")!, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat !== 1) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat, repeat); }
  texCache.set(key, t);
  return t;
}

const pcbTex = () => canvasTex("pcb", 512, (g, s) => {
  g.fillStyle = "#0f1a14"; g.fillRect(0, 0, s, s);
  g.strokeStyle = "rgba(240,116,62,.7)"; g.lineWidth = 2.2; g.lineJoin = "round";
  let seed = 7; const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 60; i++) {
    let x = Math.round(rnd() * 32) * 16, y = Math.round(rnd() * 32) * 16;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 5; k++) {
      const d = Math.floor(rnd() * 4), l = 16 * (1 + Math.floor(rnd() * 5));
      x += d === 0 ? l : d === 1 ? -l : d === 2 ? l * 0.7 : 0;
      y += d === 3 ? l : d === 2 ? l * 0.7 : 0;
      g.lineTo(x, y);
    }
    g.stroke();
    g.fillStyle = "#facc15"; g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = "rgba(236,236,236,.35)";
  for (let i = 0; i < 40; i++) g.fillRect(rnd() * s, rnd() * s, 10, 3);
});

const screenTex = () => canvasTex("screen", 512, (g, s) => {
  const grd = g.createLinearGradient(0, 0, s, s);
  grd.addColorStop(0, "#151a24"); grd.addColorStop(0.55, "#07080b"); grd.addColorStop(1, "#0d1018");
  g.fillStyle = grd; g.fillRect(0, 0, s, s);
  const glare = g.createLinearGradient(0, 0, s * 0.6, s * 0.6);
  glare.addColorStop(0, "rgba(255,255,255,.10)"); glare.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = glare; g.beginPath(); g.moveTo(0, 0); g.lineTo(s * 0.55, 0); g.lineTo(0, s * 0.8); g.fill();
});

const grilleTex = () => canvasTex("grille", 256, (g, s) => {
  g.fillStyle = "#2a2a30"; g.fillRect(0, 0, s, s);
  g.fillStyle = "#0b0b0d";
  for (let y = 8; y < s; y += 16) for (let x = (y / 16) % 2 ? 16 : 8; x < s; x += 16) { g.beginPath(); g.arc(x, y, 4, 0, Math.PI * 2); g.fill(); }
});

const batteryTex = () => canvasTex("battery", 512, (g, s) => {
  g.fillStyle = "#9b9ca4"; g.fillRect(0, 0, s, s);
  g.fillStyle = "#1c1c22"; g.fillRect(s * 0.12, s * 0.3, s * 0.76, s * 0.4);
  g.fillStyle = "#facc15"; g.font = `bold ${s * 0.07}px Inter, system-ui, -apple-system, sans-serif`; g.fillText("Li-ion", s * 0.18, s * 0.44);
  g.fillStyle = "rgba(236,236,236,.7)"; g.font = `${s * 0.045}px "JetBrains Mono", ui-monospace, Menlo, monospace`;
  g.fillText("3.85V  ·  DO NOT PUNCTURE", s * 0.18, s * 0.55); g.fillText("RECYCLE AT A DEPOT", s * 0.18, s * 0.63);
});

/* ---------- materials ---------- */

export function baseMaterial(kind: PartKind, material: string): THREE.MeshPhysicalMaterial {
  const m = material.toLowerCase();
  const mat = new THREE.MeshPhysicalMaterial({ color: "#2b2b31", roughness: 0.5, metalness: 0.1 });
  if (has(m, "alumin", "steel", "metal", "magnesium", "titanium")) Object.assign(mat, { metalness: 0.9, roughness: 0.32 }), mat.color.set("#8d8e96");
  else if (has(m, "copper")) Object.assign(mat, { metalness: 0.95, roughness: 0.3 }), mat.color.set("#c47a4a");
  else if (has(m, "rubber", "silicone")) Object.assign(mat, { roughness: 0.92 }), mat.color.set("#18181b");
  else if (has(m, "glass")) Object.assign(mat, { roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.04 }), mat.color.set("#0b0c10");
  else if (has(m, "abs", "plastic", "polycarbonate")) Object.assign(mat, { roughness: 0.42, clearcoat: 0.4, clearcoatRoughness: 0.35 }), mat.color.set("#26262c");
  if (kind === "frame" && !has(m, "plastic")) Object.assign(mat, { metalness: 0.88, roughness: 0.3 }), mat.color.set("#7e8089");
  return mat;
}

/* ---------- builders (canonical frame: u × v × t) ---------- */

type Build = (u: number, v: number, t: number, mat: THREE.MeshPhysicalMaterial) => THREE.Object3D[];
const M = (g: THREE.BufferGeometry, m: THREE.Material) => new THREE.Mesh(g, m);
const cyl = (r: number, len: number, seg = 40) => new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2); // axis along z
const corner = (u: number, v: number) => Math.min(u, v) * 0.14;

const builders: Record<PartKind, Build> = {
  screen: (u, v, t, mat) => {
    const glass = mat.clone(); Object.assign(glass, { roughness: 0.04, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.03 }); glass.color.set("#07080a");
    const panel = M(roundedPlate(u, v, t, corner(u, v)), glass);
    const disp = M(new THREE.PlaneGeometry(u * 0.92, v * 0.9), new THREE.MeshBasicMaterial({ map: screenTex(), toneMapped: false }));
    disp.position.z = t / 2 + 0.006;
    return [panel, disp];
  },
  battery: (u, v, t, mat) => {
    const m = mat.clone(); Object.assign(m, { metalness: 0.55, roughness: 0.4, map: batteryTex() }); m.color.set("#ffffff");
    const body = M(roundedPlate(u, v, t, corner(u, v) * 0.6), m);
    const tab = M(new THREE.BoxGeometry(u * 0.25, v * 0.12, t * 0.3), new THREE.MeshStandardMaterial({ color: "#c47a4a", metalness: 0.95, roughness: 0.3 }));
    tab.position.set(0, v / 2 + v * 0.04, 0);
    return [body, tab];
  },
  board: (u, v, t, mat) => {
    const pcb = mat.clone(); Object.assign(pcb, { map: pcbTex(), roughness: 0.55, metalness: 0.2 }); pcb.color.set("#ffffff");
    const th = Math.min(t, Math.max(0.05, Math.min(u, v) * 0.03));
    const out: THREE.Object3D[] = [M(roundedPlate(u, v, th, corner(u, v) * 0.4), pcb)];
    const chip = new THREE.MeshStandardMaterial({ color: "#111114", roughness: 0.35, metalness: 0.4 });
    const shield = new THREE.MeshStandardMaterial({ color: "#b9bbc3", roughness: 0.25, metalness: 0.95 });
    const spots: [number, number, number, number, THREE.Material][] = [[-0.22, 0.12, 0.3, 0.26, shield], [0.2, -0.15, 0.22, 0.2, chip], [0.26, 0.24, 0.14, 0.14, chip], [-0.25, -0.24, 0.18, 0.12, chip], [0.02, 0.3, 0.1, 0.08, chip]];
    for (const [x, y, w, h, mm] of spots) {
      const ch = Math.max(0.04, Math.min(t * 0.6, Math.min(u, v) * 0.05));
      const c = M(new THREE.BoxGeometry(u * w, v * h, ch), mm);
      c.position.set(x * u, y * v, th / 2 + ch / 2);
      out.push(c);
    }
    return out;
  },
  camera: (u, v, t, mat) => {
    const r = Math.min(u, v) * 0.45;
    const housing = mat.clone(); Object.assign(housing, { metalness: 0.7, roughness: 0.3 }); housing.color.set("#1c1c21");
    const lens = new THREE.MeshPhysicalMaterial({ color: "#0a1020", roughness: 0.02, clearcoat: 1, emissive: "#1d2a44", emissiveIntensity: 0.5 });
    const ring = new THREE.MeshStandardMaterial({ color: "#c47a4a", metalness: 0.9, roughness: 0.25 });
    const body = M(cyl(r, t), housing);
    const glass = M(new THREE.SphereGeometry(r * 0.62, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.45), lens);
    glass.position.z = t / 2;
    const rim = M(new THREE.TorusGeometry(r * 0.7, r * 0.06, 12, 48), ring); rim.position.z = t / 2;
    return [body, glass, rim];
  },
  lens: (u, v, t) => {
    const r = Math.min(u, v) * 0.45;
    const m = new THREE.MeshPhysicalMaterial({ color: "#b8d4ff", roughness: 0.02, transmission: 0.6, thickness: 0.5, clearcoat: 1, transparent: true, opacity: 0.85 });
    return [M(cyl(r, t), m)];
  },
  speaker: (u, v, t, mat) => {
    const m = mat.clone(); Object.assign(m, { map: grilleTex(), roughness: 0.6 }); m.color.set("#ffffff");
    const body = M(roundedPlate(u, v, t, corner(u, v)), m);
    const magnet = M(cyl(Math.min(u, v) * 0.3, t * 0.6), new THREE.MeshStandardMaterial({ color: "#8d8e96", metalness: 0.9, roughness: 0.3 }));
    magnet.position.z = -t * 0.5;
    return [body, magnet];
  },
  mic: (u, v, t, mat) => {
    const r = Math.min(u, v) * 0.45;
    const m = mat.clone(); Object.assign(m, { metalness: 0.85, roughness: 0.3 }); m.color.set("#9a9ba3");
    const hole = M(new THREE.CircleGeometry(r * 0.3, 20), new THREE.MeshBasicMaterial({ color: "#050506" }));
    hole.position.z = t / 2 + 0.005;
    return [M(cyl(r, t), m), hole];
  },
  motor: (u, v, t, mat) => {
    const r = Math.min(u, v) * 0.45;
    const can = mat.clone(); Object.assign(can, { metalness: 0.9, roughness: 0.28 }); can.color.set("#a5a6ae");
    const shaft = M(cyl(r * 0.12, t * 0.6), new THREE.MeshStandardMaterial({ color: "#dcdde2", metalness: 1, roughness: 0.2 }));
    shaft.position.z = t * 0.75;
    const weight = M(new THREE.CylinderGeometry(r * 0.5, r * 0.5, t * 0.25, 24, 1, false, 0, Math.PI).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#c47a4a", metalness: 0.9, roughness: 0.3 }));
    weight.position.z = t * 1.0;
    return [M(cyl(r, t), can), shaft, weight];
  },
  fan: (u, v, t, mat) => {
    const r = Math.min(u, v) * 0.48;
    const frame = M(new THREE.TorusGeometry(r * 0.92, r * 0.07, 12, 48), mat);
    const hub = M(cyl(r * 0.25, t), mat);
    const out: THREE.Object3D[] = [frame, hub];
    const blade = new THREE.MeshStandardMaterial({ color: "#2b2b31", roughness: 0.5, side: THREE.DoubleSide });
    for (let i = 0; i < 7; i++) {
      const b = M(new THREE.PlaneGeometry(r * 0.62, r * 0.28), blade);
      const a = (i / 7) * Math.PI * 2;
      b.position.set(Math.cos(a) * r * 0.55, Math.sin(a) * r * 0.55, 0);
      b.rotation.set(0.5, 0, a);
      out.push(b);
    }
    return out;
  },
  switch: (u, v, t, mat) => {
    const body = M(roundedPlate(u, v, t * 0.7, corner(u, v) * 0.5), mat);
    const plunger = M(new THREE.BoxGeometry(u * 0.3, v * 0.3, t * 0.4), new THREE.MeshStandardMaterial({ color: "#d9d9de", roughness: 0.4 }));
    plunger.position.z = t * 0.45;
    return [body, plunger];
  },
  cable: (u, v, t, mat) => {
    const rubber = mat.clone(); Object.assign(rubber, { roughness: 0.6, metalness: 0 }); rubber.color.set("#1d1d22");
    const L = Math.max(u, v);
    const pts = [new THREE.Vector3(-L / 2, 0, 0), new THREE.Vector3(-L / 6, L * 0.12, 0), new THREE.Vector3(L / 6, -L * 0.1, 0), new THREE.Vector3(L / 2 - L * 0.12, 0, 0)];
    const r = Math.max(0.05, Math.min(u, v, t) * 0.18);
    const tube = M(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 64, r, 12), rubber);
    const plug = M(new THREE.BoxGeometry(L * 0.14, r * 4, r * 2.4), new THREE.MeshStandardMaterial({ color: "#2a2a30", roughness: 0.4 }));
    plug.position.set(L / 2 - L * 0.05, 0, 0);
    const tip = M(new THREE.BoxGeometry(L * 0.07, r * 3, r * 1.2), new THREE.MeshStandardMaterial({ color: "#c9cad1", metalness: 1, roughness: 0.22 }));
    tip.position.set(L / 2 + L * 0.04, 0, 0);
    return [tube, plug, tip];
  },
  port: (u, v, t) => {
    const metal = new THREE.MeshStandardMaterial({ color: "#c9cad1", metalness: 1, roughness: 0.22 });
    const shell = M(roundedPlate(u, v, t, Math.min(u, v) * 0.4), metal);
    const slot = M(new THREE.BoxGeometry(u * 0.7, v * 0.4, 0.02), new THREE.MeshBasicMaterial({ color: "#050506" }));
    slot.position.z = t / 2 + 0.005;
    return [shell, slot];
  },
  wheel: (u, v, t, mat) => {
    const r = Math.min(u, v) * 0.48;
    const rubber = mat.clone(); Object.assign(rubber, { roughness: 0.9, metalness: 0 }); rubber.color.set("#1b1b1f");
    const out: THREE.Object3D[] = [M(cyl(r, t, 48), rubber)];
    const rib = new THREE.MeshStandardMaterial({ color: "#2c2c32", roughness: 0.8 });
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const b = M(new THREE.BoxGeometry(r * 0.08, r * 0.14, t * 0.96), rib);
      b.position.set(Math.cos(a) * r, Math.sin(a) * r, 0); b.rotation.z = a;
      out.push(b);
    }
    const axle = M(cyl(r * 0.18, t * 1.4), new THREE.MeshStandardMaterial({ color: "#c47a4a", metalness: 0.9, roughness: 0.3 }));
    out.push(axle);
    return out;
  },
  "shell-dome": (u, v, t, mat) => {
    // a smooth dome shell, open underneath: the top of a mouse or a remote
    const g = new THREE.SphereGeometry(0.5, 64, 32, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(u, v, t * 2);
    g.translate(0, 0, -t / 2);
    const m = mat.clone(); m.side = THREE.DoubleSide;
    return [M(g, m)];
  },
  shell: (u, v, t, mat) => [M(roundedPlate(u, v, t, corner(u, v)), mat)],
  frame: (u, v, t, mat) => {
    // a hollow frame: outer rounded plate minus an inner window
    const rr = corner(u, v), wall = Math.min(u, v) * 0.07;
    const s = new THREE.Shape();
    const x = -u / 2, y = -v / 2;
    s.moveTo(x + rr, y); s.lineTo(x + u - rr, y); s.quadraticCurveTo(x + u, y, x + u, y + rr); s.lineTo(x + u, y + v - rr);
    s.quadraticCurveTo(x + u, y + v, x + u - rr, y + v); s.lineTo(x + rr, y + v); s.quadraticCurveTo(x, y + v, x, y + v - rr); s.lineTo(x, y + rr); s.quadraticCurveTo(x, y, x + rr, y);
    const hole = new THREE.Path();
    const hx = u / 2 - wall, hy = v / 2 - wall;
    hole.moveTo(-hx, -hy); hole.lineTo(hx, -hy); hole.lineTo(hx, hy); hole.lineTo(-hx, hy); hole.lineTo(-hx, -hy);
    s.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: true, bevelThickness: Math.min(0.04, t / 4), bevelSize: 0.03, bevelSegments: 2, curveSegments: 12 });
    g.translate(0, 0, -t / 2);
    return [M(g, mat)];
  },
  antenna: (u, v, t) => {
    const m = new THREE.MeshStandardMaterial({ color: "#c47a4a", metalness: 0.95, roughness: 0.3 });
    const out: THREE.Object3D[] = [];
    for (let i = 0; i < 4; i++) {
      const k = 1 - i * 0.18;
      out.push(M(new THREE.TorusGeometry(Math.min(u, v) * 0.45 * k, Math.max(0.01, t * 0.3), 8, 48), m));
    }
    return out;
  },
  capacitor: (u, v, t) => {
    const r = Math.min(u, v) * 0.45;
    const can = new THREE.MeshStandardMaterial({ color: "#2c3e66", roughness: 0.35, metalness: 0.3 });
    const top = M(new THREE.CircleGeometry(r, 32), new THREE.MeshStandardMaterial({ color: "#c9cad1", metalness: 1, roughness: 0.25 }));
    top.position.z = t / 2 + 0.003;
    return [M(cyl(r, t), can), top];
  },
  heatsink: (u, v, t) => {
    const m = new THREE.MeshStandardMaterial({ color: "#a5a6ae", metalness: 0.9, roughness: 0.35 });
    const base = M(new THREE.BoxGeometry(u, v, t * 0.25), m); base.position.z = -t * 0.375;
    const out: THREE.Object3D[] = [base];
    const n = 9;
    for (let i = 0; i < n; i++) {
      const f = M(new THREE.BoxGeometry(u * 0.04, v, t * 0.75), m);
      f.position.set(-u / 2 + (u / (n - 1)) * i, 0, t * 0.125);
      out.push(f);
    }
    return out;
  },
  keys: (u, v, t, mat) => {
    const plate = M(roundedPlate(u, v, t * 0.4, corner(u, v) * 0.5), mat);
    plate.position.z = -t * 0.3;
    const cols = 12, rows = 4;
    const kw = (u / cols) * 0.82, kh = (v / rows) * 0.8;
    const geo = roundedPlate(kw, kh, t * 0.5, Math.min(kw, kh) * 0.2);
    const keyMat = new THREE.MeshStandardMaterial({ color: "#1f1f24", roughness: 0.5 });
    const inst = new THREE.InstancedMesh(geo, keyMat, cols * rows);
    const mtx = new THREE.Matrix4();
    let i = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      mtx.makeTranslation(-u / 2 + (u / cols) * (c + 0.5), -v / 2 + (v / rows) * (r + 0.5), t * 0.15);
      inst.setMatrixAt(i++, mtx);
    }
    return [plate, inst];
  },
  generic: (u, v, t, mat) => [M(roundedPlate(u, v, t, corner(u, v) * 0.6), mat)],
};

/**
 * Build a part that fits a box of size (sx, sy, sz) in scene units.
 * Returns a group centred on the origin; all meshes carry userData.id for picking.
 */
export function buildPart(id: string, kind: PartKind, size: [number, number, number], mat: THREE.MeshPhysicalMaterial): THREE.Group {
  const [sx, sy, sz] = size;
  const thin = sx <= sy && sx <= sz ? 0 : sy <= sz ? 1 : 2;
  // canonical u × v × t, with t along the thinnest real axis
  const [u, v, t] = thin === 0 ? [sz, sy, sx] : thin === 1 ? [sx, sz, sy] : [sx, sy, sz];
  const inner = new THREE.Group();
  builders[kind](u, v, t, mat).forEach((o) => inner.add(o));
  if (thin === 0) inner.rotation.y = Math.PI / 2;
  if (thin === 1) inner.rotation.x = -Math.PI / 2;
  inner.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.userData.id = id; o.castShadow = true; } });
  const g = new THREE.Group();
  g.add(inner);
  return g;
}

/** Soft round shadow under the model, so it sits on the floor instead of floating. */
export function contactShadow(radius: number) {
  const tex = canvasTex("shadow", 256, (g, s) => {
    const grd = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    grd.addColorStop(0, "rgba(0,0,0,.55)"); grd.addColorStop(0.6, "rgba(0,0,0,.18)"); grd.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = grd; g.fillRect(0, 0, s, s);
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  return m;
}
