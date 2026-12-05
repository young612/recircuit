import type { Teardown } from "./teardown";

/* A step-by-step disassembly guide for the scanned device, written by Gemini (or built in for the samples). */

export interface GuideStep {
  title: string;
  instruction: string;
  partIds: string[];
  tip: string;
  warning: string;
}

export interface Guide {
  forDevice: string; // which teardown this guide belongs to
  safeToOpen: boolean;
  stopReason: string;
  difficulty: "easy" | "medium" | "hard";
  minutes: number;
  tools: string[];
  safety: string[];
  steps: GuideStep[];
  finish: string;
  source: "gemini" | "sample";
  model?: string;
}

export const deviceKey = (t: Teardown) => `${t.source}:${t.name}:${t.parts.map((p) => p.name).join("|")}`;

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
const strs = (v: unknown) => (Array.isArray(v) ? v.map(str).filter(Boolean) : []);

export function normalizeGuide(raw: unknown, t: Teardown, source: Guide["source"], model?: string): Guide {
  const r = (raw ?? {}) as Record<string, unknown>;
  const ids = new Set(t.parts.map((p) => p.id));
  const steps = (Array.isArray(r.steps) ? r.steps : []).slice(0, 12).map((s: Record<string, unknown>) => ({
    title: str(s.title) || "Step",
    instruction: str(s.instruction),
    partIds: strs(s.part_ids).filter((id) => ids.has(id)),
    tip: str(s.tip),
    warning: str(s.warning),
  }));
  const diff = str(r.difficulty) as Guide["difficulty"];
  return {
    forDevice: deviceKey(t),
    safeToOpen: r.safe_to_open !== false,
    stopReason: str(r.stop_reason),
    difficulty: ["easy", "medium", "hard"].includes(diff) ? diff : "medium",
    minutes: typeof r.minutes === "number" && isFinite(r.minutes) ? Math.max(1, Math.round(r.minutes)) : 20,
    tools: strs(r.tools).slice(0, 8),
    safety: strs(r.safety).slice(0, 5),
    steps,
    finish: str(r.finish),
    source,
    model,
  };
}

export async function fetchGuide(t: Teardown): Promise<Guide> {
  const sample = SAMPLE_GUIDES[t.name];
  if (t.source === "sample" && sample) return sample(t);
  const body = { teardown: { name: t.name, model_guess: t.model_guess, safety: t.safety, parts: t.parts.map(({ id, name, fate, where, material }) => ({ id, name, fate, where, material })) } };
  let r: Response;
  try {
    r = await fetch("/api/guide", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error("Couldn't reach the ReCircuit server. Is the dev server running?");
  }
  const j = (await r.json().catch(() => ({}))) as { guide?: unknown; model?: string; message?: string };
  if (!r.ok) throw new Error(j.message ?? `Server error ${r.status}`);
  return normalizeGuide(j.guide, t, "gemini", j.model);
}

/* Built-in guides for the two sample devices (part ids match SAMPLE_TEARDOWNS order). */
const SAMPLE_GUIDES: Record<string, (t: Teardown) => Guide> = {
  "Android smartphone": (t) => normalizeGuide({
    safe_to_open: true, difficulty: "medium", minutes: 35,
    tools: ["Hair dryer", "Plastic opening pick or old guitar pick", "Suction cup", "Phillips #000 screwdriver", "Plastic spudger", "Small tray for screws"],
    safety: [
      "Use plastic tools near the battery. Never puncture, bend or cut it.",
      "If the back is bulging, stop: take the whole phone to the Halton depot.",
      "Warm, not hot: a hair dryer for about a minute is enough.",
      "Wipe your data and remove the SIM first.",
    ],
    steps: [
      { title: "Back up, wipe and power off", instruction: "Back up anything you want, then factory reset the phone and power it off. Pop out the SIM tray with a paperclip.", part_ids: [], tip: "A factory reset is what makes it safe to give away or drop off.", warning: "" },
      { title: "Soften the back cover glue", instruction: "Warm the back edges with a hair dryer for about a minute. Press a suction cup near the bottom edge and lift gently to make a gap.", part_ids: [], tip: "", warning: "The back should feel warm to the touch, never too hot to hold." },
      { title: "Pry off the back cover", instruction: "Slide a plastic pick into the gap and work it slowly around the edges to cut the glue. Lift the cover off.", part_ids: ["p7"], tip: "Stay near the edge so the pick doesn't reach the battery.", warning: "" },
      { title: "Remove the camera", instruction: "Unscrew the small bracket over the camera with the #000 screwdriver. Lift the camera module out by its connector with the spudger.", part_ids: ["p1"], tip: "Camera modules are easy to reuse for motion counters and time-lapses.", warning: "" },
      { title: "Disconnect the battery first", instruction: "Find the battery connector on the logic board and pop it up with the plastic spudger. Do this before touching anything else on the board.", part_ids: [], tip: "", warning: "Plastic only here. A metal tool can short the battery." },
      { title: "Lift out the logic board", instruction: "Unscrew the board's screws, unclip any remaining ribbon cables, and lift the board out.", part_ids: ["p3"], tip: "Keep screws in the order you removed them.", warning: "" },
      { title: "Take out the speaker and microphone", instruction: "Lift the loudspeaker module and the small microphone board from the bottom of the frame.", part_ids: ["p4", "p5"], tip: "Both still work in small projects: alerts, noise logging.", warning: "" },
      { title: "Leave the battery in the frame", instruction: "If the battery lifts out with its pull-tabs, take it out. If it's glued and resists, stop and leave it attached to the frame.", part_ids: ["p2"], tip: "", warning: "Never pry a glued battery. Bring the frame with the battery inside to the depot." },
      { title: "Separate the screen and frame", instruction: "The screen is glued to the mid-frame and is easy to crack. If it works, keep it attached and reuse it as-is; otherwise leave it for recycling.", part_ids: ["p0", "p6"], tip: "", warning: "" },
    ],
    finish: "Keep the green parts (screen, camera, speaker, microphone) together in a bag. Drop the logic board, frame and back cover at any store drop-off. Take the battery, or the frame with the battery still inside, to the Halton Waste Management Site.",
  }, t, "sample"),
  "Wired USB mouse": (t) => normalizeGuide({
    safe_to_open: true, difficulty: "easy", minutes: 10,
    tools: ["Small Phillips screwdriver", "Fingernail or plastic pick"],
    safety: ["Unplug it first.", "No battery inside, so this one is safe to open."],
    steps: [
      { title: "Unplug the mouse", instruction: "Pull the USB plug out of the computer.", part_ids: [], tip: "", warning: "" },
      { title: "Find the hidden screws", instruction: "Turn the mouse over. Peel back the sticky feet pads or the label with a fingernail; the screws are usually under them.", part_ids: [], tip: "Stick the feet on a piece of tape so you can put them back.", warning: "" },
      { title: "Open the shell", instruction: "Remove the screws and lift the top shell off from the back end first.", part_ids: ["p5"], tip: "", warning: "" },
      { title: "Lift out the scroll wheel", instruction: "The wheel sits loose on its axle. Lift it straight up out of the encoder.", part_ids: ["p0"], tip: "The wheel and encoder make a great dial for a kiosk or a map.", warning: "" },
      { title: "Unclip the board", instruction: "Unplug the cable connector from the board, then lift the board out of its plastic clips. The click switches come out with it.", part_ids: ["p1", "p2", "p3"], tip: "Keep the board in one piece: it already speaks USB.", warning: "" },
      { title: "Sort the rest", instruction: "What's left is the base plate with the optical lens. Pop the lens out if you want it.", part_ids: ["p4", "p6"], tip: "", warning: "" },
    ],
    finish: "Keep the wheel, board, switches and cable for reuse. The shell, base plate and lens go to any store drop-off. Nothing here is hazardous.",
  }, t, "sample"),
};
