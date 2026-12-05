/* The teardown a photo turns into: what the device is, and every part with its fate and rough 3D layout. */

export type Fate = "reuse" | "recycle" | "hazardous";

export interface TPart {
  id: string;
  name: string;
  where: "visible" | "inside";
  fate: Fate;
  material: string;
  shape: "box" | "cylinder";
  x: number; y: number; z: number; // centre, -0.5..0.5 of the device box
  w: number; h: number; d: number; // size, fraction of the device box
  why: string;
  reuse_idea: string;
  test: string;
}

export interface Teardown {
  is_electronic: boolean;
  name: string;
  model_guess: string;
  category: string;
  confidence: number;
  summary: string;
  body_shape: "slab" | "box" | "rounded" | "cylinder";
  size: { w: number; h: number; d: number }; // mm
  outline: number[]; // body width along its length, 9 stations, 0..1 (see body3d.ts)
  profile: number[]; // body height along its length, 9 stations, 0..1
  safety: string;
  parts: TPart[];
  source: "gemini" | "sample";
  model?: string;
  /** where the real 3D mesh from Modly is kept (IndexedDB), if one was made */
  meshKey?: string;
}

export const FATE: Record<Fate, { label: string; color: string; hint: string }> = {
  reuse: { label: "Reuse", color: "#4ade80", hint: "Works as-is in a new build" },
  recycle: { label: "Recycle", color: "#f0743e", hint: "Certified e-waste drop-off" },
  hazardous: { label: "Hazardous", color: "#facc15", hint: "Handle with care, municipal depot" },
};

const clamp = (v: unknown, lo: number, hi: number, def: number) => {
  const n = typeof v === "number" && isFinite(v) ? v : def;
  return Math.min(hi, Math.max(lo, n));
};
const str = (v: unknown, def = "") => (typeof v === "string" ? v.trim() : def);

/** 9 silhouette stations in 0..1, or [] to use the default shape for the body style. */
function stations(v: unknown): number[] {
  if (!Array.isArray(v) || v.length < 3) return [];
  const nums = v.slice(0, 15).map((x) => (typeof x === "number" && isFinite(x) ? Math.min(1, Math.max(0.05, x)) : 1));
  const max = Math.max(...nums);
  return max > 0 ? nums.map((x) => x / max) : [];
}

/** Gemini output is close to the schema but never trusted blindly: clamp numbers, default strings. */
export function normalize(raw: unknown, source: Teardown["source"], model?: string): Teardown {
  const r = (raw ?? {}) as Record<string, unknown>;
  const parts = Array.isArray(r.parts) ? (r.parts as Record<string, unknown>[]) : [];
  const shape = str(r.body_shape) as Teardown["body_shape"];
  return {
    is_electronic: r.is_electronic !== false,
    name: str(r.name, "Unknown device"),
    model_guess: str(r.model_guess),
    category: str(r.category),
    confidence: clamp(r.confidence, 0, 1, 0.5),
    summary: str(r.summary),
    body_shape: ["slab", "box", "rounded", "cylinder"].includes(shape) ? shape : "box",
    size: { w: clamp(r.size_w_mm, 10, 2000, 120), h: clamp(r.size_h_mm, 5, 2000, 60), d: clamp(r.size_d_mm, 3, 2000, 40) },
    outline: stations(r.outline),
    profile: stations(r.profile),
    safety: str(r.safety),
    source,
    model,
    parts: parts.slice(0, 16).map((p, i) => {
      const w = clamp(p.w, 0.03, 1, 0.3), h = clamp(p.h, 0.03, 1, 0.3), d = clamp(p.d, 0.03, 1, 0.2);
      const fate = str(p.fate) as Fate;
      return {
        id: `p${i}`,
        name: str(p.name, `Part ${i + 1}`),
        where: p.where === "inside" ? "inside" : "visible",
        fate: fate in FATE ? fate : "recycle",
        material: str(p.material),
        shape: p.shape === "cylinder" ? "cylinder" : "box",
        // keep the part inside the box
        x: clamp(p.x, -0.5 + w / 2, 0.5 - w / 2, 0), y: clamp(p.y, -0.5 + h / 2, 0.5 - h / 2, 0), z: clamp(p.z, -0.5 + d / 2, 0.5 - d / 2, 0),
        w, h, d,
        why: str(p.why),
        reuse_idea: str(p.reuse_idea, "none"),
        test: str(p.test, "none"),
      };
    }),
  };
}

/** Shrink to at most 1280px on the long side; Gemini doesn't need more and uploads stay fast. */
export async function toJpeg(src: string, max = 1280): Promise<string> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(img.naturalWidth * k);
  c.height = Math.round(img.naturalHeight * k);
  c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL("image/jpeg", 0.86);
}

export class TeardownError extends Error {
  constructor(message: string, public code: string) { super(message); }
}

export async function analyzePhoto(dataUrl: string): Promise<Teardown> {
  const image = await toJpeg(dataUrl);
  let r: Response;
  try {
    r = await fetch("/api/teardown", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ image }) });
  } catch {
    throw new TeardownError("Couldn't reach the ReCircuit server. Is the dev server running?", "network");
  }
  const body = (await r.json().catch(() => ({}))) as { teardown?: unknown; model?: string; error?: string; message?: string };
  if (!r.ok) throw new TeardownError(body.message ?? `Server error ${r.status}`, body.error ?? "server");
  return normalize(body.teardown, "gemini", body.model);
}

/* Built-in samples: the 3D view works with no key and no network (useful as a demo fallback). */
export const SAMPLE_TEARDOWNS: Record<"phone" | "mouse" | "laptop" | "case", Teardown> = {
  phone: normalize({
    is_electronic: true, name: "Android smartphone", model_guess: "About 2016, 5-inch class", category: "Phone", confidence: 0.9,
    summary: "A typical slab phone: glass screen on the front, a battery glued in the middle and a small logic board at the top.",
    body_shape: "slab", size_w_mm: 71, size_h_mm: 143, size_d_mm: 8,
    safety: "Lithium battery inside. If the back is bulging, don't open it: take it to a municipal depot.",
    parts: [
      { name: "Display and touch glass", where: "visible", fate: "reuse", material: "Glass, LCD/OLED", shape: "box", x: 0, y: 0, z: 0.4, w: 0.94, h: 0.9, d: 0.15, why: "Still lights up and responds; usable as a small status screen.", reuse_idea: "A trail counter or bus-stop display", test: "Open any app and check for dead lines or touch spots." },
      { name: "Rear camera module", where: "visible", fate: "reuse", material: "Plastic, glass lens", shape: "cylinder", x: -0.3, y: 0.4, z: -0.35, w: 0.15, h: 0.07, d: 0.25, why: "Camera modules keep working long after the phone is retired.", reuse_idea: "Motion counter, time-lapse camera", test: "Wave a hand in front of it in the camera app." },
      { name: "Lithium-ion battery", where: "inside", fate: "hazardous", material: "Li-ion pouch", shape: "box", x: 0, y: -0.12, z: 0, w: 0.8, h: 0.55, d: 0.35, why: "Fire risk if punctured or swollen.", reuse_idea: "none", test: "Look for bulging; never puncture." },
      { name: "Logic board", where: "inside", fate: "recycle", material: "PCB, gold, copper", shape: "box", x: 0, y: 0.3, z: 0, w: 0.86, h: 0.28, d: 0.15, why: "No practical reuse alone, but rich in recoverable metals.", reuse_idea: "none", test: "none" },
      { name: "Speaker", where: "inside", fate: "reuse", material: "Magnet, paper cone", shape: "box", x: 0.25, y: -0.45, z: 0, w: 0.25, h: 0.06, d: 0.2, why: "Small speakers are easy to wire into new projects.", reuse_idea: "Alert chime for a sensor", test: "Play a sound before taking it out." },
      { name: "Microphone", where: "inside", fate: "reuse", material: "MEMS", shape: "box", x: -0.2, y: -0.46, z: 0, w: 0.06, h: 0.04, d: 0.08, why: "Works for sound-level logging.", reuse_idea: "Street noise log", test: "Clap and watch a level meter." },
      { name: "Aluminium mid-frame", where: "inside", fate: "recycle", material: "Aluminium", shape: "box", x: 0, y: 0, z: -0.1, w: 1, h: 1, d: 0.1, why: "Clean aluminium is highly recyclable.", reuse_idea: "none", test: "none" },
      { name: "Back cover", where: "visible", fate: "recycle", material: "Glass or plastic", shape: "box", x: 0, y: 0, z: -0.45, w: 1, h: 1, d: 0.08, why: "Cracked cover; no reuse value.", reuse_idea: "none", test: "none" },
    ],
  }, "sample"),
  mouse: normalize({
    is_electronic: true, name: "Wired USB mouse", model_guess: "Generic optical, two buttons + wheel", category: "Computer accessory", confidence: 0.95,
    summary: "A simple USB mouse: a shell, one controller board that already speaks USB, a scroll wheel encoder and an optical sensor.",
    body_shape: "rounded", size_w_mm: 62, size_h_mm: 38, size_d_mm: 115,
    outline: [0.72, 0.9, 0.98, 1, 1, 0.97, 0.9, 0.78, 0.6],
    profile: [0.5, 0.78, 0.94, 1, 0.97, 0.88, 0.74, 0.58, 0.42],
    safety: "No battery. Safe to open with a small screwdriver.",
    parts: [
      { name: "Scroll wheel and encoder", where: "visible", fate: "reuse", material: "Rubber, plastic, metal contacts", shape: "cylinder", x: 0, y: 0.35, z: 0.22, w: 0.12, h: 0.28, d: 0.2, why: "Already sends clean scroll steps over USB.", reuse_idea: "Map dial for a library exhibit", test: "Scroll five clicks on a test page." },
      { name: "Controller board", where: "inside", fate: "reuse", material: "PCB", shape: "box", x: 0, y: -0.15, z: 0, w: 0.75, h: 0.08, d: 0.6, why: "Keeping the board intact means nothing to program.", reuse_idea: "Any USB input device", test: "Pointer moves when plugged in." },
      { name: "Micro switches", where: "inside", fate: "reuse", material: "Plastic, metal", shape: "box", x: 0, y: 0.05, z: 0.3, w: 0.6, h: 0.12, d: 0.1, why: "Click switches outlive the mouse.", reuse_idea: "Arcade-style buttons", test: "Click both buttons on a test page." },
      { name: "USB cable", where: "visible", fate: "reuse", material: "Copper, PVC", shape: "cylinder", x: 0, y: 0, z: 0.47, w: 0.1, h: 0.1, d: 0.06, why: "Working cables are always useful.", reuse_idea: "Power or data lead", test: "Pointer moves when plugged in." },
      { name: "Optical sensor", where: "inside", fate: "recycle", material: "Silicon, plastic lens", shape: "box", x: 0, y: -0.3, z: -0.05, w: 0.18, h: 0.12, d: 0.18, why: "Not needed for a dial, and hard to reuse alone.", reuse_idea: "none", test: "none" },
      { name: "Top shell", where: "visible", fate: "recycle", material: "ABS plastic", shape: "box", x: 0, y: 0.25, z: 0, w: 1, h: 0.5, d: 1, why: "Plastic housing; recycle unless reused as a cradle.", reuse_idea: "none", test: "none" },
      { name: "Base plate", where: "visible", fate: "recycle", material: "ABS plastic", shape: "box", x: 0, y: -0.45, z: 0, w: 1, h: 0.1, d: 1, why: "Plastic housing.", reuse_idea: "none", test: "none" },
    ],
  }, "sample"),
  laptop: normalize({
    is_electronic: true, name: "Laptop", model_guess: "13-inch aluminium ultrabook, about 2018", category: "Computer", confidence: 0.9,
    summary: "A thin laptop: the display in the lid, a keyboard deck on top, and the battery, board, fan and SSD under the bottom cover.",
    body_shape: "slab", size_w_mm: 304, size_h_mm: 14, size_d_mm: 212,
    safety: "Large lithium battery inside. Unplug and shut down first; never pry or bend the cells.",
    parts: [
      { name: "Display panel", where: "visible", fate: "reuse", material: "LCD, glass", shape: "box", x: 0, y: 0.4, z: -0.4, w: 0.9, h: 0.1, d: 0.1, why: "Works with a cheap driver board as a monitor.", reuse_idea: "Second screen for a library kiosk", test: "Check for dead pixels on a white page." },
      { name: "Keyboard", where: "visible", fate: "recycle", material: "Plastic, metal plate", shape: "box", x: 0, y: 0.4, z: -0.1, w: 0.9, h: 0.1, d: 0.5, why: "Wired into the top case; hard to reuse alone.", reuse_idea: "none", test: "none" },
      { name: "Trackpad", where: "visible", fate: "reuse", material: "Glass, PCB", shape: "box", x: 0, y: 0.35, z: 0.25, w: 0.42, h: 0.1, d: 0.38, why: "Precision touch input with its own controller.", reuse_idea: "Touch control for an exhibit", test: "Move the pointer before you open it." },
      { name: "Lithium-ion battery pack", where: "inside", fate: "hazardous", material: "Li-ion cells", shape: "box", x: 0, y: -0.1, z: 0.25, w: 0.9, h: 0.3, d: 0.4, why: "Fire risk if punctured or swollen.", reuse_idea: "none", test: "Look for swelling; never puncture." },
      { name: "Mainboard", where: "inside", fate: "recycle", material: "PCB, gold, copper", shape: "box", x: -0.15, y: -0.1, z: -0.25, w: 0.66, h: 0.1, d: 0.4, why: "Soldered CPU and memory; rich in recoverable metals.", reuse_idea: "none", test: "none" },
      { name: "M.2 SSD", where: "inside", fate: "reuse", material: "PCB, NAND flash", shape: "box", x: 0.05, y: 0, z: -0.12, w: 0.26, h: 0.06, d: 0.1, why: "Fast storage that drops into any M.2 slot or USB enclosure.", reuse_idea: "Portable drive for a makerspace", test: "Wipe it, then read it in a USB enclosure." },
      { name: "Cooling fan", where: "inside", fate: "reuse", material: "Plastic, motor", shape: "cylinder", x: 0.33, y: 0, z: -0.28, w: 0.18, h: 0.4, d: 0.25, why: "Quiet 5 V blower.", reuse_idea: "Fume extractor for a soldering bench", test: "Spin it by hand: smooth, no grinding." },
      { name: "Copper heat pipe", where: "inside", fate: "recycle", material: "Copper", shape: "box", x: 0.1, y: 0.1, z: -0.3, w: 0.5, h: 0.06, d: 0.1, why: "Clean copper is worth recycling.", reuse_idea: "none", test: "none" },
      { name: "Stereo speakers", where: "inside", fate: "reuse", material: "Magnet, plastic", shape: "box", x: 0, y: 0, z: 0.05, w: 1, h: 0.5, d: 0.45, why: "Small enclosed speakers, easy to wire up.", reuse_idea: "Audio for a talking sign", test: "Play a sound before opening." },
      { name: "Webcam", where: "visible", fate: "reuse", material: "Plastic, glass lens", shape: "box", x: 0, y: 0.45, z: -0.48, w: 0.08, h: 0.05, d: 0.03, why: "Most laptop webcams are USB inside.", reuse_idea: "Doorbell or plant time-lapse camera", test: "Open the camera app first." },
      { name: "Bottom cover", where: "visible", fate: "recycle", material: "Aluminium", shape: "box", x: 0, y: -0.45, z: 0, w: 1, h: 0.08, d: 1, why: "Clean aluminium is highly recyclable.", reuse_idea: "none", test: "none" },
      { name: "Lid cover", where: "visible", fate: "recycle", material: "Aluminium", shape: "box", x: 0, y: 0.45, z: -0.5, w: 1, h: 0.08, d: 0.06, why: "Aluminium shell.", reuse_idea: "none", test: "none" },
    ],
  }, "sample"),
  case: normalize({
    is_electronic: true, name: "Wireless earbud charging case", model_guess: "Pill-shaped TWS case with USB-C", category: "Audio accessory", confidence: 0.85,
    summary: "A clamshell case: a magnetic lid, a cradle that holds the buds on pogo pins, and a small battery and charging board underneath.",
    body_shape: "rounded", size_w_mm: 64, size_h_mm: 50, size_d_mm: 24,
    safety: "Small lithium battery glued inside. Don't cut or crush the shell; a swollen case goes to a depot whole.",
    parts: [
      { name: "Outer Plastic Enclosure", where: "visible", fate: "recycle", material: "Polycarbonate", shape: "box", x: 0, y: -0.2, z: 0, w: 1, h: 0.6, d: 1, why: "Glossy plastic shell; recycle.", reuse_idea: "none", test: "none" },
      { name: "Internal Cradle Carrier", where: "inside", fate: "recycle", material: "ABS plastic", shape: "box", x: 0, y: 0.05, z: 0, w: 0.95, h: 0.35, d: 0.85, why: "Moulded to the earbuds; no use alone.", reuse_idea: "none", test: "none" },
      { name: "Spring-Loaded Pogo Pins", where: "inside", fate: "reuse", material: "Gold-plated brass", shape: "box", x: 0, y: -0.1, z: 0, w: 0.6, h: 0.1, d: 0.3, why: "Spring contacts are handy for magnetic chargers.", reuse_idea: "Charging dock for a sensor badge", test: "Press each pin: it should spring back." },
      { name: "Lid Alignment Neodymium Magnets", where: "inside", fate: "reuse", material: "Neodymium", shape: "cylinder", x: 0, y: 0.35, z: 0, w: 0.5, h: 0.1, d: 0.2, why: "Strong small magnets, always useful.", reuse_idea: "Snap-shut lid for a display box", test: "none" },
      { name: "Lithium-Ion Polymer Battery", where: "inside", fate: "hazardous", material: "Li-ion polymer", shape: "box", x: 0, y: -0.3, z: 0, w: 0.55, h: 0.15, d: 0.6, why: "Fire risk if punctured.", reuse_idea: "none", test: "Look for swelling; never puncture." },
      { name: "Main Charging PCB", where: "inside", fate: "recycle", material: "PCB", shape: "box", x: 0, y: -0.4, z: 0, w: 0.55, h: 0.05, d: 0.6, why: "Tiny board; recover the metals.", reuse_idea: "none", test: "none" },
      { name: "USB-C Port Assembly", where: "visible", fate: "recycle", material: "Steel, gold", shape: "box", x: 0, y: -0.47, z: 0, w: 0.15, h: 0.06, d: 0.14, why: "Soldered to the board.", reuse_idea: "none", test: "none" },
      { name: "Wireless charging coil", where: "inside", fate: "recycle", material: "Copper", shape: "box", x: 0, y: -0.46, z: 0, w: 0.5, h: 0.03, d: 0.6, why: "Copper winding.", reuse_idea: "none", test: "none" },
    ],
  }, "sample"),
};
