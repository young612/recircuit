import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

/*
  Detailed procedural parts. Gemini tells us each part's name, material, size and position; we pick a
  builder from the name and model it with real detail: circuit boards covered in SMD components, gold
  contacts and silkscreen; screws; ribbon flex cables; multi-ring camera lenses with coated glass;
  pillowed battery pouches; brushed anisotropic metal; clearcoat plastic with a fine grain.

  Every builder works in a canonical frame: width u along x, height v along y, thickness t along z.
  The caller rotates the group so z lines up with the part's thinnest real axis.
  Palette follows the app (Plume): accent #f0743e, hazard #facc15, Inter / JetBrains Mono.
*/

export type PartKind =
  | "screen" | "battery" | "board" | "camera" | "speaker" | "mic" | "motor" | "fan" | "switch"
  | "cable" | "port" | "wheel" | "shell-dome" | "shell" | "frame" | "antenna" | "capacitor"
  | "heatsink" | "keys" | "lens" | "stick" | "dpad" | "buttons" | "caps" | "sensor" | "generic";

const has = (s: string, ...w: string[]) => w.some((x) => s.includes(x));

/** `device` is the device's name and category: some part names mean different things on different devices. */
export function kindOf(name: string, material: string, bodyShape: string, device = ""): PartKind {
  const n = name.toLowerCase();
  const m = material.toLowerCase();
  const gamepad = /controller|gamepad|game pad|joypad|joy-con|remote/i.test(device);
  if (has(n, "battery", "cell pack")) return "battery";
  if (has(n, "display", "screen", "lcd", "oled", "touch glass", "touchscreen", "monitor panel")) return "screen";
  if (has(n, "cable", "cord", "wire", "lead")) return "cable";
  if (has(n, "wheel", "encoder", "knob", "dial")) return "wheel";
  if (has(n, "camera", "webcam", "image sensor")) return "camera";
  // "PCB with sensor" is the board; a sensor on its own is a small chip, not a camera lens
  if (has(n, "pcb", "circuit board", "mainboard", "main board", "motherboard", "logic board")) return "board";
  if (has(n, "sensor")) return "sensor";
  if (has(n, "lens", "prism", "optical")) return "lens";
  if (has(n, "speaker", "earpiece", "buzzer", "driver")) return "speaker";
  if (has(n, "microswitch", "micro switch", "micro-switch")) return "switch"; // not a microphone
  if (/\bmic(s|rophones?)?\b/.test(n)) return "mic";
  if (has(n, "fan", "blower")) return "fan";
  if (has(n, "motor", "vibrat", "haptic")) return "motor";
  // the moulded shell, even when its name mentions the buttons moulded into it
  if (has(n, "shell", "housing", "casing", "enclosure")) return bodyShape === "rounded" && !has(n, "base", "bottom") ? "shell-dome" : "shell";
  // controls on remotes / controllers / gamepads
  if (has(n, "thumbstick", "joystick", "analog stick", "analogue stick", "analog")) return "stick";
  if (has(n, "d-pad", "dpad", "directional pad", "direction pad", "directional button")) return "dpad";
  // coloured A/B/X/Y face buttons only on a gamepad; a mouse's DPI or extra buttons are plain switches
  if (has(n, "abxy", "face button", "action button") || (gamepad && has(n, "buttons", "keypad buttons") && !has(n, "left", "right", "click", "mouse", "side", "volume", "power"))) return "buttons";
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

/* ---------- geometry helpers ---------- */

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
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bev, bevelSize: bev, bevelSegments: 4, curveSegments: 18 });
  g.translate(0, 0, -depth / 2);
  g.computeVertexNormals();
  return g;
}

/** A soft "pillow" box: every edge rounded, like a battery pouch or a moulded part. */
const pillow = (w: number, h: number, d: number, r = Math.min(w, h, d) * 0.45) =>
  new RoundedBoxGeometry(w, h, d, 5, Math.max(0.005, Math.min(r, w / 2, h / 2, d / 2) - 0.001));

const cyl = (r: number, len: number, seg = 48) => new THREE.CylinderGeometry(r, r, len, seg).rotateX(Math.PI / 2); // axis along z

/** A flat ribbon (flex cable) swept along a curve. */
function ribbon(points: THREE.Vector3[], width: number, mat: THREE.Material) {
  const curve = new THREE.CatmullRomCurve3(points);
  const n = 48, pos: number[] = [], idx: number[] = [];
  const up = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i <= n; i++) {
    const p = curve.getPoint(i / n), tan = curve.getTangent(i / n);
    const side = new THREE.Vector3().crossVectors(tan, up).normalize().multiplyScalar(width / 2);
    pos.push(p.x - side.x, p.y - side.y, p.z - side.z, p.x + side.x, p.y + side.y, p.z + side.z);
    if (i < n) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}

/** Deterministic random, so the same part always looks the same. */
function rng(seed: number) { let s = seed % 233280; return () => ((s = (s * 9301 + 49297) % 233280) / 233280); }

/* ---------- textures ---------- */

const texCache = new Map<string, THREE.Texture>();
function canvasTex(key: string, size: number, paint: (g: CanvasRenderingContext2D, s: number) => void, opts: { repeat?: number; color?: boolean } = {}) {
  const hit = texCache.get(key);
  if (hit) return hit;
  const c = document.createElement("canvas");
  c.width = c.height = size;
  paint(c.getContext("2d")!, size);
  const t = new THREE.CanvasTexture(c);
  if (opts.color !== false) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (opts.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(opts.repeat, opts.repeat); }
  texCache.set(key, t);
  return t;
}

/** Fine grain for plastic and a directional brush for metal (bump maps, linear). */
const grainTex = () => canvasTex("grain", 256, (g, s) => {
  const img = g.createImageData(s, s);
  const r = rng(11);
  for (let i = 0; i < img.data.length; i += 4) { const v = 118 + r() * 20; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
  g.putImageData(img, 0, 0);
}, { repeat: 6, color: false });

const brushTex = () => canvasTex("brush", 256, (g, s) => {
  g.fillStyle = "#808080"; g.fillRect(0, 0, s, s);
  const r = rng(5);
  for (let i = 0; i < 900; i++) { const y = r() * s; g.strokeStyle = `rgba(${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},${r() > 0.5 ? 255 : 0},.06)`; g.beginPath(); g.moveTo(0, y); g.lineTo(s, y + r() * 2); g.stroke(); }
}, { repeat: 2, color: false });

const pcbTex = () => canvasTex("pcb", 1024, (g, s) => {
  g.fillStyle = "#0e1a13"; g.fillRect(0, 0, s, s);
  const r = rng(7);
  // ground pour
  g.fillStyle = "rgba(30,60,42,.55)";
  for (let i = 0; i < 14; i++) g.fillRect(r() * s, r() * s, 80 + r() * 160, 60 + r() * 120);
  // traces
  g.lineJoin = "round"; g.lineCap = "round";
  for (let i = 0; i < 140; i++) {
    let x = Math.round(r() * 64) * 16, y = Math.round(r() * 64) * 16;
    g.strokeStyle = r() > 0.75 ? "rgba(240,116,62,.75)" : "rgba(150,170,130,.35)";
    g.lineWidth = r() > 0.85 ? 5 : 2;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 4; k++) {
      const d = Math.floor(r() * 4), l = 16 * (1 + Math.floor(r() * 6));
      x += d === 0 ? l : d === 1 ? -l : d === 2 ? l * 0.7 : 0;
      y += d === 3 ? l : d === 2 ? l * 0.7 : 0;
      g.lineTo(x, y);
    }
    g.stroke();
    g.fillStyle = "#d8b45a"; g.beginPath(); g.arc(x, y, 4.5, 0, Math.PI * 2); g.fill();
    g.fillStyle = "#0e1a13"; g.beginPath(); g.arc(x, y, 1.6, 0, Math.PI * 2); g.fill();
  }
  // silkscreen labels and outlines
  g.fillStyle = "rgba(236,236,236,.75)"; g.strokeStyle = "rgba(236,236,236,.5)"; g.lineWidth = 1.5;
  g.font = `600 14px "JetBrains Mono", ui-monospace, monospace`;
  const refs = ["U1", "U2", "C12", "C7", "R22", "R4", "L3", "Q1", "J2", "TP4", "D1", "C31", "R9", "Y1"];
  for (let i = 0; i < 40; i++) {
    const x = r() * (s - 60), y = r() * (s - 30);
    g.fillText(refs[i % refs.length], x, y);
    if (r() > 0.5) g.strokeRect(x - 6, y + 6, 30 + r() * 30, 14 + r() * 14);
  }
  g.font = `600 22px Inter, system-ui, sans-serif`; g.fillText("REV 2.1", s * 0.06, s * 0.95);
});

const screenTex = () => canvasTex("screen", 512, (g, s) => {
  const grd = g.createLinearGradient(0, 0, s, s);
  grd.addColorStop(0, "#161b26"); grd.addColorStop(0.55, "#06070a"); grd.addColorStop(1, "#0d1018");
  g.fillStyle = grd; g.fillRect(0, 0, s, s);
  const glare = g.createLinearGradient(0, 0, s * 0.6, s * 0.6);
  glare.addColorStop(0, "rgba(255,255,255,.12)"); glare.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = glare; g.beginPath(); g.moveTo(0, 0); g.lineTo(s * 0.55, 0); g.lineTo(0, s * 0.8); g.fill();
});

const grilleTex = () => canvasTex("grille", 256, (g, s) => {
  g.fillStyle = "#2b2b31"; g.fillRect(0, 0, s, s);
  g.fillStyle = "#08080a";
  for (let y = 6; y < s; y += 12) for (let x = (y / 12) % 2 ? 12 : 6; x < s; x += 12) { g.beginPath(); g.arc(x, y, 3.4, 0, Math.PI * 2); g.fill(); }
});

const batteryTex = () => canvasTex("battery", 1024, (g, s) => {
  const grd = g.createLinearGradient(0, 0, s, s);
  grd.addColorStop(0, "#a9aab2"); grd.addColorStop(1, "#8c8d95");
  g.fillStyle = grd; g.fillRect(0, 0, s, s);
  g.fillStyle = "#18181d"; g.fillRect(s * 0.1, s * 0.28, s * 0.8, s * 0.44);
  g.fillStyle = "#facc15"; g.font = `700 ${s * 0.075}px Inter, system-ui, sans-serif`; g.fillText("Li-ion Polymer", s * 0.15, s * 0.4);
  g.fillStyle = "rgba(236,236,236,.75)"; g.font = `${s * 0.036}px "JetBrains Mono", ui-monospace, monospace`;
  g.fillText("3.85V  3000mAh  11.55Wh", s * 0.15, s * 0.49);
  g.fillText("DO NOT PUNCTURE, BEND OR HEAT", s * 0.15, s * 0.56);
  g.fillStyle = "#facc15"; g.fillText("RECYCLE AT A DEPOT, NEVER IN GARBAGE", s * 0.15, s * 0.64);
  // recycling symbol
  g.strokeStyle = "rgba(236,236,236,.7)"; g.lineWidth = 6;
  g.beginPath(); g.arc(s * 0.8, s * 0.82, s * 0.05, 0, Math.PI * 1.7); g.stroke();
});

const chipTex = (label: string) => canvasTex(`chip-${label}`, 256, (g, s) => {
  g.fillStyle = "#121215"; g.fillRect(0, 0, s, s);
  g.fillStyle = "rgba(236,236,236,.55)"; g.font = `600 ${s * 0.12}px "JetBrains Mono", ui-monospace, monospace`;
  g.fillText(label, s * 0.12, s * 0.45);
  g.font = `${s * 0.08}px "JetBrains Mono", ui-monospace, monospace`; g.fillText("2316 TW", s * 0.12, s * 0.62);
  g.beginPath(); g.arc(s * 0.15, s * 0.82, s * 0.04, 0, Math.PI * 2); g.fill();
});

/* ---------- materials ---------- */

const metal = (color = "#8d8e96", rough = 0.3) => new THREE.MeshPhysicalMaterial({ color, metalness: 1, roughness: rough, anisotropy: 0.7, bumpMap: brushTex(), bumpScale: 0.6 });
const gold = () => new THREE.MeshStandardMaterial({ color: "#d4a94e", metalness: 1, roughness: 0.22 });
const copper = () => new THREE.MeshStandardMaterial({ color: "#c97a48", metalness: 1, roughness: 0.28 });
const tin = () => new THREE.MeshStandardMaterial({ color: "#cfd0d6", metalness: 1, roughness: 0.25 });
const blackPlastic = () => new THREE.MeshPhysicalMaterial({ color: "#141417", roughness: 0.45, clearcoat: 0.3, clearcoatRoughness: 0.4 });

export function baseMaterial(kind: PartKind, material: string): THREE.MeshPhysicalMaterial {
  const m = material.toLowerCase();
  const mat = new THREE.MeshPhysicalMaterial({ color: "#2a2a30", roughness: 0.45, metalness: 0.05, clearcoat: 0.35, clearcoatRoughness: 0.3, bumpMap: grainTex(), bumpScale: 0.25 });
  if (has(m, "alumin", "steel", "metal", "magnesium", "titanium")) { Object.assign(mat, { metalness: 1, roughness: 0.3, clearcoat: 0, anisotropy: 0.7, bumpMap: brushTex(), bumpScale: 0.6 }); mat.color.set("#9a9ba3"); }
  else if (has(m, "copper")) { Object.assign(mat, { metalness: 1, roughness: 0.28, clearcoat: 0 }); mat.color.set("#c97a48"); }
  else if (has(m, "rubber", "silicone")) { Object.assign(mat, { roughness: 0.92, clearcoat: 0 }); mat.color.set("#17171a"); }
  else if (has(m, "glass")) { Object.assign(mat, { roughness: 0.04, clearcoat: 1, clearcoatRoughness: 0.03, bumpMap: null }); mat.color.set("#0b0c10"); }
  else if (has(m, "abs", "plastic", "polycarbonate")) { Object.assign(mat, { roughness: 0.38, clearcoat: 0.55, clearcoatRoughness: 0.28 }); mat.color.set("#25252b"); }
  if (kind === "frame" && !has(m, "plastic")) { Object.assign(mat, { metalness: 1, roughness: 0.28, clearcoat: 0, anisotropy: 0.8, bumpMap: brushTex(), bumpScale: 0.6 }); mat.color.set("#8a8c95"); }
  return mat;
}

/* ---------- small reusable details ---------- */

const M = (g: THREE.BufferGeometry, m: THREE.Material) => new THREE.Mesh(g, m);
const corner = (u: number, v: number) => Math.min(u, v) * 0.14;

/** Phillips screws at the four corners of a part, on its top face. */
function screws(u: number, v: number, z: number, size: number): THREE.Object3D[] {
  const r = Math.max(0.03, size);
  const head = M(new THREE.CylinderGeometry(r, r * 1.05, r * 0.6, 24).rotateX(Math.PI / 2), tin());
  const slot = new THREE.MeshBasicMaterial({ color: "#2a2a2e" });
  const out: THREE.Object3D[] = [];
  const ix = u / 2 - r * 2.4, iy = v / 2 - r * 2.4;
  for (const [x, y] of [[-ix, -iy], [ix, -iy], [-ix, iy], [ix, iy]]) {
    const h = head.clone(); h.position.set(x, y, z + r * 0.3); out.push(h);
    const a = M(new THREE.BoxGeometry(r * 1.2, r * 0.22, 0.01), slot); a.position.set(x, y, z + r * 0.61); out.push(a);
    const b = a.clone(); b.rotation.z = Math.PI / 2; out.push(b);
  }
  return out;
}

/** Hundreds of tiny SMD resistors / capacitors as two instanced meshes (body + tinned ends). */
function smd(u: number, v: number, z: number, count: number, seed: number, avoid: { x: number; y: number; w: number; h: number }[]) {
  const r = rng(seed);
  const unit = Math.min(u, v) * 0.028;
  const bodyGeo = new THREE.BoxGeometry(unit * 1.6, unit * 0.8, unit * 0.5);
  const endGeo = new THREE.BoxGeometry(unit * 0.35, unit * 0.82, unit * 0.52);
  const bodies = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ color: "#1c1a18", roughness: 0.6 }), count);
  const ends = new THREE.InstancedMesh(endGeo, tin(), count * 2);
  const caps = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ color: "#8a6a3a", roughness: 0.55 }), Math.floor(count / 3));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1);
  let placed = 0, cap = 0, tries = 0;
  while (placed < count && tries < count * 8) {
    tries++;
    const x = (r() - 0.5) * u * 0.9, y = (r() - 0.5) * v * 0.9;
    if (avoid.some((a) => Math.abs(x - a.x) < a.w / 2 + unit && Math.abs(y - a.y) < a.h / 2 + unit)) continue;
    const rot = r() > 0.5 ? 0 : Math.PI / 2;
    q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), rot);
    const isCap = r() > 0.7 && cap < caps.count;
    m.compose(new THREE.Vector3(x, y, z + unit * 0.25), q, one);
    if (isCap) caps.setMatrixAt(cap++, m); else bodies.setMatrixAt(placed, m);
    const dx = Math.cos(rot) * unit * 0.72, dy = Math.sin(rot) * unit * 0.72;
    m.compose(new THREE.Vector3(x + dx, y + dy, z + unit * 0.25), q, one); ends.setMatrixAt(placed * 2, m);
    m.compose(new THREE.Vector3(x - dx, y - dy, z + unit * 0.25), q, one); ends.setMatrixAt(placed * 2 + 1, m);
    placed++;
  }
  bodies.count = placed; ends.count = placed * 2; caps.count = cap;
  return [bodies, ends, caps];
}

/** An IC package with a printed label and silver gull-wing pins along two sides. */
function chip(w: number, h: number, t: number, label: string): THREE.Object3D[] {
  const body = M(new THREE.BoxGeometry(w, h, t), new THREE.MeshStandardMaterial({ color: "#ffffff", map: chipTex(label), roughness: 0.4, metalness: 0.1 }));
  const n = Math.max(4, Math.round(w / (t * 0.9)));
  const pins = new THREE.InstancedMesh(new THREE.BoxGeometry(w / n * 0.45, t * 0.7, t * 0.25), tin(), n * 2);
  const mx = new THREE.Matrix4();
  for (let i = 0; i < n; i++) {
    const x = -w / 2 + (w / n) * (i + 0.5);
    mx.makeTranslation(x, h / 2 + t * 0.3, -t * 0.35); pins.setMatrixAt(i, mx);
    mx.makeTranslation(x, -h / 2 - t * 0.3, -t * 0.35); pins.setMatrixAt(n + i, mx);
  }
  return [body, pins];
}

/* ---------- builders (canonical frame: u × v × t) ---------- */

type Build = (u: number, v: number, t: number, mat: THREE.MeshPhysicalMaterial) => THREE.Object3D[];

const builders: Record<PartKind, Build> = {
  screen: (u, v, t, mat) => {
    const glass = mat.clone(); Object.assign(glass, { roughness: 0.03, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.02, bumpMap: null, ior: 1.5, reflectivity: 0.6 }); glass.color.set("#050608");
    const panel = M(roundedPlate(u, v, t, corner(u, v)), glass);
    const disp = M(new THREE.PlaneGeometry(u * 0.92, v * 0.92), new THREE.MeshBasicMaterial({ map: screenTex(), toneMapped: false }));
    disp.position.z = t / 2 + 0.004;
    const punch = M(new THREE.CircleGeometry(Math.min(u, v) * 0.025, 32), new THREE.MeshBasicMaterial({ color: "#000000" }));
    punch.position.set(0, v * 0.43, t / 2 + 0.006);
    // display flex cable folding round the back
    const flex = ribbon([new THREE.Vector3(0, -v / 2 + v * 0.02, -t / 2), new THREE.Vector3(0, -v / 2 - v * 0.04, -t * 1.6), new THREE.Vector3(0, -v / 2 + v * 0.06, -t * 2.6)], u * 0.22,
      new THREE.MeshPhysicalMaterial({ color: "#c8792c", roughness: 0.35, metalness: 0.2, transmission: 0.15, side: THREE.DoubleSide }));
    return [panel, disp, punch, flex];
  },
  battery: (u, v, t, mat) => {
    const pouch = mat.clone(); Object.assign(pouch, { metalness: 0.45, roughness: 0.38, clearcoat: 0.6, clearcoatRoughness: 0.25, map: batteryTex(), bumpMap: null }); pouch.color.set("#ffffff");
    const body = M(pillow(u, v, t, Math.min(t * 0.48, Math.min(u, v) * 0.05)), pouch);
    // protection board strip and nickel tabs at the top edge
    const pcm = M(new THREE.BoxGeometry(u * 0.7, v * 0.06, t * 0.25), new THREE.MeshStandardMaterial({ color: "#0f2a1c", roughness: 0.5 }));
    pcm.position.set(0, v / 2 + v * 0.03, 0);
    const tabA = M(new THREE.BoxGeometry(u * 0.08, v * 0.05, t * 0.08), tin()); tabA.position.set(-u * 0.15, v / 2 + v * 0.065, t * 0.05);
    const tabB = tabA.clone(); tabB.position.x = u * 0.15;
    const conn = M(new THREE.BoxGeometry(u * 0.12, v * 0.04, t * 0.3), gold()); conn.position.set(u * 0.25, v / 2 + v * 0.06, t * 0.1);
    return [body, pcm, tabA, tabB, conn];
  },
  board: (u, v, t, mat) => {
    const pcb = mat.clone(); Object.assign(pcb, { map: pcbTex(), roughness: 0.42, metalness: 0.15, clearcoat: 0.6, clearcoatRoughness: 0.2, bumpMap: null }); pcb.color.set("#ffffff");
    const th = Math.min(t, Math.max(0.05, Math.min(u, v) * 0.03));
    const top = th / 2;
    const out: THREE.Object3D[] = [M(roundedPlate(u, v, th, corner(u, v) * 0.35), pcb)];
    // big parts: shielded SoC, memory, PMIC, connectors
    const shield = metal("#b9bbc3", 0.22);
    const ch = Math.max(0.03, Math.min(t * 0.5, Math.min(u, v) * 0.045));
    const big = [
      { x: -0.22, y: 0.12, w: 0.32, h: 0.28 },
      { x: 0.2, y: -0.16, w: 0.2, h: 0.17 },
      { x: 0.27, y: 0.24, w: 0.13, h: 0.13 },
      { x: -0.26, y: -0.26, w: 0.16, h: 0.11 },
    ];
    const can = M(pillow(u * big[0].w, v * big[0].h, ch, ch * 0.3), shield); can.position.set(big[0].x * u, big[0].y * v, top + ch / 2); out.push(can);
    const labels = ["SOC", "LPDDR4", "PMIC", "USB"];
    big.slice(1).forEach((b, i) => chip(u * b.w, v * b.h, ch * 0.6, labels[i + 1]).forEach((o) => { o.position.x += b.x * u; o.position.y += b.y * v; o.position.z += top + ch * 0.3; out.push(o); }));
    // board-to-board connectors (gold)
    for (const [x, y] of [[0.05, 0.36], [-0.05, -0.38]]) {
      const c = M(new THREE.BoxGeometry(u * 0.16, v * 0.05, ch * 0.45), gold()); c.position.set(x * u, y * v, top + ch * 0.22); out.push(c);
    }
    // gold edge fingers along one side
    const fingers = new THREE.InstancedMesh(new THREE.BoxGeometry(u * 0.025, v * 0.06, th * 0.08), gold(), 14);
    const mx = new THREE.Matrix4();
    for (let i = 0; i < 14; i++) { mx.makeTranslation(-u * 0.33 + i * u * 0.05, -v / 2 + v * 0.04, top + 0.002); fingers.setMatrixAt(i, mx); }
    out.push(fingers);
    out.push(...smd(u, v, top, 160, Math.round(u * 1000 + v * 100), big.map((b) => ({ x: b.x * u, y: b.y * v, w: b.w * u, h: b.h * v }))));
    out.push(...screws(u, v, top, Math.min(u, v) * 0.028));
    return out;
  },
  camera: (u, v, t) => {
    const r = Math.min(u, v) * 0.46;
    const housing = metal("#1d1d22", 0.35);
    const barrel = M(cyl(r * 0.78, t * 1.15), new THREE.MeshStandardMaterial({ color: "#0b0b0d", roughness: 0.5 }));
    barrel.position.z = t * 0.08;
    const out: THREE.Object3D[] = [M(pillow(r * 2, r * 2, t, r * 0.25), housing), barrel];
    // coated lens: iridescent glass, a few rings stepping in
    const coat = new THREE.MeshPhysicalMaterial({ color: "#06080f", roughness: 0.02, metalness: 0.1, clearcoat: 1, iridescence: 1, iridescenceIOR: 1.35, iridescenceThicknessRange: [180, 420] });
    const glass = M(new THREE.SphereGeometry(r * 0.56, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.32), coat);
    glass.position.z = t * 0.66;
    out.push(glass);
    const ringMat = [copper(), new THREE.MeshStandardMaterial({ color: "#2a2a30", metalness: 0.8, roughness: 0.3 }), tin()];
    [0.74, 0.64, 0.58].forEach((k, i) => { const ring = M(new THREE.TorusGeometry(r * k, r * 0.035, 12, 64), ringMat[i]); ring.position.z = t * 0.66; out.push(ring); });
    const flex = ribbon([new THREE.Vector3(r, 0, -t * 0.3), new THREE.Vector3(r * 1.6, 0, -t * 0.6), new THREE.Vector3(r * 2.2, 0, -t * 0.2)], r * 0.6,
      new THREE.MeshPhysicalMaterial({ color: "#c8792c", roughness: 0.35, side: THREE.DoubleSide }));
    out.push(flex);
    return out;
  },
  lens: (u, v, t) => {
    const r = Math.min(u, v) * 0.45;
    const m = new THREE.MeshPhysicalMaterial({ color: "#cfe0ff", roughness: 0.02, transmission: 0.85, thickness: 0.6, ior: 1.5, clearcoat: 1, transparent: true });
    const lensBody = M(cyl(r, t), m);
    const holder = M(new THREE.TorusGeometry(r * 1.02, r * 0.12, 12, 48), blackPlastic());
    return [lensBody, holder];
  },
  speaker: (u, v, t, mat) => {
    const m = mat.clone(); Object.assign(m, { map: grilleTex(), roughness: 0.55, clearcoat: 0, bumpMap: null }); m.color.set("#ffffff");
    const body = M(pillow(u, v, t, Math.min(u, v, t) * 0.35), m);
    const gasket = M(new THREE.TorusGeometry(Math.min(u, v) * 0.42, Math.min(u, v) * 0.04, 10, 48), new THREE.MeshStandardMaterial({ color: "#121214", roughness: 0.9 }));
    gasket.scale.set(u / Math.min(u, v), v / Math.min(u, v), 1); gasket.position.z = t / 2;
    const magnet = M(cyl(Math.min(u, v) * 0.3, t * 0.6), metal("#9a9ba3", 0.25)); magnet.position.z = -t * 0.5;
    const pads = [-1, 1].map((sgn) => { const p = M(new THREE.BoxGeometry(u * 0.07, v * 0.12, t * 0.1), gold()); p.position.set(sgn * u * 0.3, -v * 0.36, t / 2 + 0.003); return p; });
    return [body, gasket, magnet, ...pads];
  },
  mic: (u, v, t) => {
    const r = Math.min(u, v) * 0.45;
    const can = M(cyl(r, t), metal("#a5a6ae", 0.25));
    const hole = M(new THREE.CircleGeometry(r * 0.28, 24), new THREE.MeshBasicMaterial({ color: "#030304" })); hole.position.z = t / 2 + 0.004;
    const board = M(new THREE.BoxGeometry(r * 2.6, r * 2.6, t * 0.25), new THREE.MeshStandardMaterial({ color: "#0f2a1c", roughness: 0.5 })); board.position.z = -t * 0.6;
    return [can, hole, board];
  },
  motor: (u, v, t) => {
    const r = Math.min(u, v) * 0.45;
    const can = M(cyl(r, t), metal("#aeafb7", 0.22));
    const shaft = M(cyl(r * 0.1, t * 0.7), tin()); shaft.position.z = t * 0.8;
    const weight = M(new THREE.CylinderGeometry(r * 0.55, r * 0.55, t * 0.28, 32, 1, false, 0, Math.PI).rotateX(Math.PI / 2), copper()); weight.position.z = t * 1.08;
    const leads = [-1, 1].map((sgn) => { const l = M(new THREE.BoxGeometry(r * 0.15, r * 0.6, t * 0.06), gold()); l.position.set(sgn * r * 0.4, -r * 1.1, -t * 0.3); return l; });
    return [can, shaft, weight, ...leads];
  },
  fan: (u, v, t, mat) => {
    const r = Math.min(u, v) * 0.48;
    const frame = M(pillow(r * 2, r * 2, t, r * 0.2), mat);
    const well = M(cyl(r * 0.94, t * 1.02), new THREE.MeshBasicMaterial({ color: "#050506" }));
    const hub = M(cyl(r * 0.26, t * 1.05), blackPlastic());
    const out: THREE.Object3D[] = [frame, well, hub];
    const blade = new THREE.MeshPhysicalMaterial({ color: "#1d1d22", roughness: 0.4, clearcoat: 0.5, side: THREE.DoubleSide });
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2;
      const b = M(new THREE.PlaneGeometry(r * 0.6, r * 0.26), blade);
      b.position.set(Math.cos(a) * r * 0.58, Math.sin(a) * r * 0.58, t * 0.52); b.rotation.set(0.55, 0, a);
      out.push(b);
    }
    out.push(...screws(r * 2, r * 2, t / 2, r * 0.06));
    return out;
  },
  switch: (u, v, t, mat) => {
    // a wide part is really several small switches in a row (e.g. a mouse's left and right buttons)
    const n = Math.max(1, Math.min(4, Math.round(u / v / 1.6)));
    const sw = u / n * 0.55;
    const out: THREE.Object3D[] = [];
    for (let i = 0; i < n; i++) {
      const cx = n === 1 ? 0 : -u / 2 + (u / n) * (i + 0.5);
      const w = n === 1 ? u : sw;
      const body = M(pillow(w, v, t * 0.65, Math.min(w, v, t) * 0.12), mat); body.position.x = cx;
      const plunger = M(pillow(w * 0.3, v * 0.3, t * 0.4, Math.min(w, v) * 0.05), new THREE.MeshStandardMaterial({ color: "#e7e7ea", roughness: 0.35 }));
      plunger.position.set(cx, 0, t * 0.45);
      out.push(body, plunger);
      [-1, 0, 1].forEach((k) => { const l = M(new THREE.BoxGeometry(w * 0.08, v * 0.25, t * 0.06), tin()); l.position.set(cx + k * w * 0.32, -v * 0.55, -t * 0.2); out.push(l); });
    }
    return out;
  },
  cable: (u, v, t) => {
    const L = Math.max(u, v);
    const jacket = new THREE.MeshPhysicalMaterial({ color: "#19191d", roughness: 0.55, clearcoat: 0.3, clearcoatRoughness: 0.5, bumpMap: grainTex(), bumpScale: 0.2 });
    const r = Math.max(0.05, Math.min(u, v, t) * 0.18);
    const pts = [new THREE.Vector3(-L / 2, 0, 0), new THREE.Vector3(-L / 4, L * 0.14, 0), new THREE.Vector3(L / 8, -L * 0.12, 0), new THREE.Vector3(L / 2 - L * 0.18, 0, 0)];
    const tube = M(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 96, r, 16), jacket);
    const relief = M(new THREE.CylinderGeometry(r * 1.2, r * 1.6, L * 0.08, 20).rotateZ(Math.PI / 2), blackPlastic()); relief.position.set(L / 2 - L * 0.14, 0, 0);
    const plug = M(pillow(L * 0.12, r * 4.2, r * 2.6, r * 0.8), blackPlastic()); plug.position.set(L / 2 - L * 0.06, 0, 0);
    const tip = M(pillow(L * 0.07, r * 3, r * 1.3, r * 0.3), tin()); tip.position.set(L / 2 + L * 0.035, 0, 0);
    return [tube, relief, plug, tip];
  },
  port: (u, v, t) => {
    const shell = M(pillow(u, v, t, Math.min(u, v) * 0.45), tin());
    const slot = M(pillow(u * 0.78, v * 0.5, 0.02, v * 0.2), new THREE.MeshBasicMaterial({ color: "#050506" })); slot.position.z = t / 2 + 0.004;
    const tongue = M(new THREE.BoxGeometry(u * 0.55, v * 0.15, 0.02), gold()); tongue.position.z = t / 2 + 0.008;
    return [shell, slot, tongue];
  },
  wheel: (u, v, t) => {
    const r = Math.min(u, v) * 0.48;
    const out: THREE.Object3D[] = [M(cyl(r * 0.92, t, 64), new THREE.MeshStandardMaterial({ color: "#1a1a1d", roughness: 0.9 }))];
    const rib = new THREE.InstancedMesh(pillow(r * 0.1, r * 0.16, t * 0.95, r * 0.03), new THREE.MeshStandardMaterial({ color: "#2a2a30", roughness: 0.85 }), 32);
    const mx = new THREE.Matrix4(), q = new THREE.Quaternion();
    for (let i = 0; i < 32; i++) { const a = (i / 32) * Math.PI * 2; q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), a); mx.compose(new THREE.Vector3(Math.cos(a) * r * 0.95, Math.sin(a) * r * 0.95, 0), q, new THREE.Vector3(1, 1, 1)); rib.setMatrixAt(i, mx); }
    out.push(rib);
    const axle = M(cyl(r * 0.16, t * 1.6), copper()); out.push(axle);
    const encoder = M(pillow(r * 0.9, r * 0.9, t * 0.5, r * 0.08), new THREE.MeshStandardMaterial({ color: "#2b6a3a", roughness: 0.5 })); encoder.position.z = -t * 0.95; out.push(encoder);
    return out;
  },
  "shell-dome": (u, v, t, mat) => {
    // a smooth dome shell, open underneath, with a seam line around the rim
    const g = new THREE.SphereGeometry(0.5, 96, 48, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(u, v, t * 2);
    g.translate(0, 0, -t / 2);
    const m = mat.clone(); m.side = THREE.DoubleSide;
    const seam = M(new THREE.TorusGeometry(0.5, 0.004, 8, 96).scale(u, v, 1), new THREE.MeshBasicMaterial({ color: "#0a0a0c" })); seam.position.z = -t / 2;
    return [M(g, m), seam];
  },
  shell: (u, v, t, mat) => {
    const out: THREE.Object3D[] = [M(roundedPlate(u, v, t, corner(u, v)), mat)];
    out.push(...screws(u, v, t / 2, Math.min(u, v) * 0.022));
    return out;
  },
  frame: (u, v, t, mat) => {
    const rr = corner(u, v), wall = Math.min(u, v) * 0.06;
    const s = new THREE.Shape();
    const x = -u / 2, y = -v / 2;
    s.moveTo(x + rr, y); s.lineTo(x + u - rr, y); s.quadraticCurveTo(x + u, y, x + u, y + rr); s.lineTo(x + u, y + v - rr);
    s.quadraticCurveTo(x + u, y + v, x + u - rr, y + v); s.lineTo(x + rr, y + v); s.quadraticCurveTo(x, y + v, x, y + v - rr); s.lineTo(x, y + rr); s.quadraticCurveTo(x, y, x + rr, y);
    const hole = new THREE.Path();
    const hx = u / 2 - wall, hy = v / 2 - wall, hr = Math.max(0.01, rr - wall);
    hole.moveTo(-hx + hr, -hy); hole.lineTo(hx - hr, -hy); hole.quadraticCurveTo(hx, -hy, hx, -hy + hr); hole.lineTo(hx, hy - hr);
    hole.quadraticCurveTo(hx, hy, hx - hr, hy); hole.lineTo(-hx + hr, hy); hole.quadraticCurveTo(-hx, hy, -hx, hy - hr); hole.lineTo(-hx, -hy + hr); hole.quadraticCurveTo(-hx, -hy, -hx + hr, -hy);
    s.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: true, bevelThickness: Math.min(0.04, t / 4), bevelSize: 0.03, bevelSegments: 3, curveSegments: 16 });
    g.translate(0, 0, -t / 2);
    const out: THREE.Object3D[] = [M(g, mat)];
    // inner mid-plate and side buttons
    const plate = M(new THREE.BoxGeometry(u - wall * 2.2, v - wall * 2.2, t * 0.25), metal("#5f6068", 0.4)); out.push(plate);
    [[0.15, 0.08], [0.3, 0.12]].forEach(([y, h]) => { const b = M(pillow(wall * 0.6, v * h, t * 0.5, wall * 0.2), mat); b.position.set(u / 2 + wall * 0.2, v * y, 0); out.push(b); });
    out.push(...screws(u - wall * 3, v - wall * 3, t * 0.13, Math.min(u, v) * 0.018));
    return out;
  },
  antenna: (u, v, t) => {
    const out: THREE.Object3D[] = [];
    for (let i = 0; i < 6; i++) {
      const k = 1 - i * 0.12;
      out.push(M(new THREE.TorusGeometry(Math.min(u, v) * 0.45 * k, Math.max(0.008, t * 0.22), 8, 64), copper()));
    }
    out.push(M(new THREE.BoxGeometry(u * 0.95, v * 0.95, t * 0.15), new THREE.MeshStandardMaterial({ color: "#1a1a1d", roughness: 0.7 })));
    return out;
  },
  capacitor: (u, v, t) => {
    const r = Math.min(u, v) * 0.45;
    const can = M(cyl(r, t), new THREE.MeshPhysicalMaterial({ color: "#2c3e66", roughness: 0.3, clearcoat: 0.6 }));
    const top = M(new THREE.CircleGeometry(r, 32), tin()); top.position.z = t / 2 + 0.003;
    const vent = M(new THREE.BoxGeometry(r * 1.4, r * 0.06, 0.01), new THREE.MeshBasicMaterial({ color: "#555" })); vent.position.z = t / 2 + 0.006;
    const vent2 = vent.clone(); vent2.rotation.z = Math.PI / 2;
    const stripe = M(new THREE.CylinderGeometry(r * 1.005, r * 1.005, t * 0.98, 32, 1, true, 0, Math.PI / 3).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: "#9aa3b8", roughness: 0.4, side: THREE.DoubleSide }));
    return [can, top, vent, vent2, stripe];
  },
  heatsink: (u, v, t) => {
    const m = metal("#a8aab2", 0.3);
    const base = M(new THREE.BoxGeometry(u, v, t * 0.22), m); base.position.z = -t * 0.39;
    const n = 14;
    const fins = new THREE.InstancedMesh(new THREE.BoxGeometry(u * 0.025, v, t * 0.78), m, n);
    const mx = new THREE.Matrix4();
    for (let i = 0; i < n; i++) { mx.makeTranslation(-u / 2 + u * 0.03 + ((u * 0.94) / (n - 1)) * i, 0, t * 0.11); fins.setMatrixAt(i, mx); }
    const pipe = M(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-u * 0.55, -v * 0.2, -t * 0.3), new THREE.Vector3(0, -v * 0.2, -t * 0.3), new THREE.Vector3(u * 0.55, v * 0.2, -t * 0.3)]), 40, Math.min(u, v) * 0.03, 12), copper());
    return [base, fins, pipe];
  },
  keys: (u, v, t, mat) => {
    const plate = M(roundedPlate(u, v, t * 0.4, corner(u, v) * 0.5), metal("#3a3b42", 0.45));
    plate.position.z = -t * 0.3;
    const cols = 14, rows = 5;
    const kw = (u / cols) * 0.84, kh = (v / rows) * 0.8;
    const inst = new THREE.InstancedMesh(pillow(kw, kh, t * 0.55, Math.min(kw, kh) * 0.18), new THREE.MeshPhysicalMaterial({ color: "#1d1d22", roughness: 0.55, clearcoat: 0.2, bumpMap: grainTex(), bumpScale: 0.2 }), cols * rows);
    const mtx = new THREE.Matrix4();
    let i = 0;
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) { mtx.makeTranslation(-u / 2 + (u / cols) * (c + 0.5), -v / 2 + (v / rows) * (r + 0.5), t * 0.15); inst.setMatrixAt(i++, mtx); }
    void mat;
    return [plate, inst];
  },
  stick: (u, v, t) => {
    // a thumbstick: a domed boot, a stem and a cupped rubber cap with a grip ring
    const r = Math.min(u, v) * 0.48;
    const rubber = new THREE.MeshPhysicalMaterial({ color: "#1b1b1f", roughness: 0.85, bumpMap: grainTex(), bumpScale: 0.4 });
    const boot = M(new THREE.SphereGeometry(r * 0.95, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, 0.35), blackPlastic());
    boot.position.z = -t * 0.45;
    const stem = M(cyl(r * 0.28, t * 0.6), blackPlastic()); stem.position.z = -t * 0.05;
    const cap = M(cyl(r * 0.78, t * 0.22, 48), rubber); cap.position.z = t * 0.35;
    const rim = M(new THREE.TorusGeometry(r * 0.74, r * 0.07, 12, 48), rubber); rim.position.z = t * 0.47;
    const dish = M(new THREE.SphereGeometry(r * 0.8, 40, 12, 0, Math.PI * 2, 0, 0.6).rotateX(-Math.PI / 2).scale(1, 1, 0.25), new THREE.MeshPhysicalMaterial({ color: "#232328", roughness: 0.75, side: THREE.DoubleSide }));
    dish.position.z = t * 0.62;
    return [boot, stem, cap, rim, dish];
  },
  dpad: (u, v, t) => {
    // a cross-shaped directional pad on a shallow round well
    const m = new THREE.MeshPhysicalMaterial({ color: "#2a2a30", roughness: 0.45, clearcoat: 0.5, clearcoatRoughness: 0.3 });
    const arm = Math.min(u, v);
    const a = M(pillow(arm * 0.92, arm * 0.3, t * 0.6, arm * 0.06), m);
    const b = M(pillow(arm * 0.3, arm * 0.92, t * 0.6, arm * 0.06), m);
    const well = M(cyl(arm * 0.52, t * 0.15), new THREE.MeshStandardMaterial({ color: "#111114", roughness: 0.7 })); well.position.z = -t * 0.3;
    const arrows = [0, 1, 2, 3].map((k) => {
      const tri = M(new THREE.CircleGeometry(arm * 0.06, 3), new THREE.MeshBasicMaterial({ color: "#55555c" }));
      const ang = (k * Math.PI) / 2;
      tri.position.set(Math.cos(ang) * arm * 0.34, Math.sin(ang) * arm * 0.34, t * 0.31);
      tri.rotation.z = ang;
      return tri;
    });
    return [well, a, b, ...arrows];
  },
  buttons: (u, v, t) => {
    // four round face buttons in a diamond (A / B / X / Y)
    const r = Math.min(u, v) * 0.17;
    const colors = ["#3f9a5a", "#c0453c", "#3b6fb5", "#cfb33f"];
    const spots: [number, number][] = [[0, -0.3], [0.3, 0], [-0.3, 0], [0, 0.3]];
    const out: THREE.Object3D[] = [];
    spots.forEach(([x, y], i) => {
      const cap = M(cyl(r, t * 0.55, 40), new THREE.MeshPhysicalMaterial({ color: colors[i], roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.15, transmission: 0.1 }));
      cap.position.set(x * u, y * v, t * 0.1);
      const ring = M(new THREE.TorusGeometry(r * 1.08, r * 0.08, 10, 40), new THREE.MeshStandardMaterial({ color: "#121215", roughness: 0.6 }));
      ring.position.set(x * u, y * v, -t * 0.12);
      out.push(cap, ring);
    });
    return out;
  },
  caps: (u, v, t, mat) => {
    // visible buttons on a moulded shell (a mouse's thumb buttons): rounded caps in a row along u
    const n = Math.max(1, Math.min(3, Math.round(u / (v * 2.6))));
    const gap = Math.min(u * 0.05, v * 0.25);
    const w = (u - gap * (n - 1)) / n;
    const m = mat.clone(); m.color.offsetHSL(0, 0, 0.035);
    return Array.from({ length: n }, (_, i) => {
      const cap = M(pillow(w, v, t, Math.min(w, v, t) * 0.48), m);
      cap.position.x = -u / 2 + w / 2 + i * (w + gap);
      return cap;
    });
  },
  sensor: (u, v, t) => {
    // an optical / IR sensor: a small black package with a window, on its clear light-guide lens
    const s = Math.min(u, v);
    const lens = M(pillow(u, v, t * 0.45, Math.min(u, v, t) * 0.2), new THREE.MeshPhysicalMaterial({ color: "#dbe7f3", roughness: 0.06, transmission: 0.75, thickness: 0.4, ior: 1.49, clearcoat: 1, transparent: true }));
    lens.position.z = -t * 0.27;
    const ic = chip(s * 0.62, s * 0.62, t * 0.5, "OPTICAL");
    ic.forEach((o) => (o.position.z += t * 0.22));
    const win = M(new THREE.CircleGeometry(s * 0.1, 32), new THREE.MeshPhysicalMaterial({ color: "#0d1a26", roughness: 0.05, clearcoat: 1 }));
    win.position.z = t * 0.47 + 0.002;
    return [lens, ...ic, win];
  },
  generic: (u, v, t, mat) => [M(pillow(u, v, t, Math.min(u, v, t) * 0.25), mat)],
};

/**
 * Build a part that fits a box of size (sx, sy, sz) in scene units.
 * Returns a group centred on the origin; all meshes carry userData.id for picking and cast/receive shadows.
 */
export function buildPart(id: string, kind: PartKind, size: [number, number, number], mat: THREE.MeshPhysicalMaterial): THREE.Group {
  const [sx, sy, sz] = size;
  const thin = sx <= sy && sx <= sz ? 0 : sy <= sz ? 1 : 2;
  const [u, v, t] = thin === 0 ? [sz, sy, sx] : thin === 1 ? [sx, sz, sy] : [sx, sy, sz];
  const inner = new THREE.Group();
  builders[kind](u, v, t, mat).forEach((o) => inner.add(o));
  if (thin === 0) inner.rotation.y = Math.PI / 2;
  if (thin === 1) inner.rotation.x = -Math.PI / 2;
  inner.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.userData.id = id; o.castShadow = true; o.receiveShadow = true; } });
  const g = new THREE.Group();
  g.add(inner);
  return g;
}

/** Build a part in its canonical frame (u along x, v along y, its face along +z), for callers that orient it themselves. */
export function buildCanonical(id: string, kind: PartKind, u: number, v: number, t: number, mat: THREE.MeshPhysicalMaterial): THREE.Group {
  const g = new THREE.Group();
  builders[kind](u, v, t, mat).forEach((o) => g.add(o));
  g.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.userData.id = id; o.castShadow = true; o.receiveShadow = true; } });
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
