import type { Plugin } from "vite";
import type { IncomingMessage, ServerResponse } from "node:http";

/*
  POST /api/teardown  { image: "data:image/jpeg;base64,..." }  ->  Teardown JSON
  Runs inside the Vite dev/preview server so GEMINI_API_KEY never reaches the browser.
  Model: GEMINI_MODEL if set, otherwise the newest general "flash" model the key can use.
*/

const API = "https://generativelanguage.googleapis.com/v1beta";

const PROMPT = `You are an electronics teardown and e-waste expert helping someone in Ontario, Canada decide what to do with an old device.
Look at the photo and identify the device as precisely as the image allows.
Then list its main parts (6 to 12): the ones you can see, plus the ones that are almost certainly inside for this kind of device.

For every part give:
- where: "visible" if you can see it in the photo, "inside" if inferred from the device type.
- fate:
  - "reuse": a working module someone could take out and use again as-is (screens, cameras, speakers, motors, fans, switches, buttons, scroll wheels, cables, USB/controller boards that still work, power supplies).
  - "recycle": no practical reuse; should go to a certified e-waste recycler (generic circuit boards, plastic housings, metal frames, glass).
  - "hazardous": needs special handling (lithium/NiMH batteries, swollen batteries, CRTs, mercury lamps, large capacitors).
- An approximate 3D layout INSIDE the device's bounding box, in normalized coordinates:
  x = left(-0.5) to right(+0.5), y = bottom(-0.5) to top(+0.5), z = back(-0.5) to front(+0.5),
  and size w,h,d as fractions of the device size (0.02 to 1). Keep parts inside the box and roughly where they really sit.
- shape: "box" or "cylinder".
- material, a one-sentence why for the fate, one concrete reuse idea (or "none"), and a quick test to check it works (or "none").

size_mm is your best estimate of the whole device's width, height and depth.

SILHOUETTE (important, it is used to build the device's real 3D body):
Take the device's longest dimension that is NOT its thickness; call it its length. Imagine 9 evenly spaced cross-sections along it, from -0.5 to +0.5 in the same x/y/z coordinates as the parts.
- outline: 9 numbers, the device's width at each cross-section as a fraction (0 to 1) of its maximum width. A phone is all 1s; a mouse is narrower at the button end and widest near the palm, e.g. [0.62,0.86,0.96,1,1,0.98,0.94,0.86,0.7]; a game controller dips in the middle and widens at the grips.
- profile: 9 numbers, its thickness/height at each cross-section as a fraction (0 to 1) of its maximum. A phone is all 1s; a mouse rises to a hump near the back, e.g. [0.4,0.62,0.8,0.92,1,0.98,0.9,0.76,0.55].
- body_shape: "rounded" for smooth, organic, hand-held shapes (mouse, remote, controller, earbuds case); "slab" for flat rectangles (phone, tablet, laptop lid); "box" for boxy things (router, speaker box, console); "cylinder" for round things.
Keep the parts inside this silhouette, and put visible top parts (buttons, wheels, lenses) at the surface.
If the photo does not show an electronic device, set is_electronic to false and return an empty parts list.
Be honest about uncertainty in confidence (0 to 1). Plain language, no marketing.`;

const S = (type: string, extra: Record<string, unknown> = {}) => ({ type, ...extra });
const SCHEMA = S("OBJECT", {
  properties: {
    is_electronic: S("BOOLEAN"),
    name: S("STRING"),
    model_guess: S("STRING"),
    category: S("STRING"),
    confidence: S("NUMBER"),
    summary: S("STRING"),
    body_shape: S("STRING", { enum: ["slab", "box", "rounded", "cylinder"] }),
    size_w_mm: S("NUMBER"), size_h_mm: S("NUMBER"), size_d_mm: S("NUMBER"),
    outline: S("ARRAY", { items: S("NUMBER") }),
    profile: S("ARRAY", { items: S("NUMBER") }),
    safety: S("STRING"),
    parts: S("ARRAY", {
      items: S("OBJECT", {
        properties: {
          name: S("STRING"),
          where: S("STRING", { enum: ["visible", "inside"] }),
          fate: S("STRING", { enum: ["reuse", "recycle", "hazardous"] }),
          material: S("STRING"),
          shape: S("STRING", { enum: ["box", "cylinder"] }),
          x: S("NUMBER"), y: S("NUMBER"), z: S("NUMBER"),
          w: S("NUMBER"), h: S("NUMBER"), d: S("NUMBER"),
          why: S("STRING"), reuse_idea: S("STRING"), test: S("STRING"),
        },
        required: ["name", "where", "fate", "shape", "x", "y", "z", "w", "h", "d", "why"],
      }),
    }),
  },
  required: ["is_electronic", "name", "confidence", "summary", "body_shape", "size_w_mm", "size_h_mm", "size_d_mm", "parts"],
});

let cachedPool: string[] | null = null;
let lastGood: string | null = null;

function version(name: string) {
  const m = name.match(/gemini-(\d+)(?:\.(\d+))?/);
  return m ? +m[1] * 100 + +(m[2] ?? 0) : 0;
}

/** Candidate models, best first. A pinned GEMINI_MODEL goes first; the rest are fallbacks for busy periods. */
async function modelPool(key: string, preferred?: string): Promise<string[]> {
  if (!cachedPool) cachedPool = await listModels(key);
  const pool = preferred ? [preferred, ...cachedPool.filter((m) => m !== preferred)] : cachedPool;
  // try whichever answered last time first
  return lastGood && pool.includes(lastGood) ? [lastGood, ...pool.filter((m) => m !== lastGood)] : pool;
}

async function listModels(key: string): Promise<string[]> {
  const r = await fetch(`${API}/models?pageSize=200`, { headers: { "x-goog-api-key": key } });
  if (!r.ok) throw new Error(`Couldn't list Gemini models (${r.status}). Check the API key.`);
  const { models = [] } = (await r.json()) as { models?: { name: string; supportedGenerationMethods?: string[] }[] };
  const usable = models
    .filter((m) => m.supportedGenerationMethods?.includes("generateContent"))
    .map((m) => m.name.replace(/^models\//, ""))
    .filter((n) => n.startsWith("gemini-") && !/lite|image|tts|live|audio|embed|thinking|exp|robotics|computer|nano/.test(n));
  const byVersion = (a: string, b: string) => version(b) - version(a) || a.length - b.length;
  const flash = usable.filter((n) => n.includes("flash")).sort(byVersion);
  const others = usable.filter((n) => !n.includes("flash")).sort(byVersion);
  const pool = [...flash, ...others].slice(0, 5);
  if (!pool.length) throw new Error("This key has no Gemini model that can read images.");
  return pool;
}

const BUSY = new Set([429, 500, 503, 504]);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Ask each candidate model in turn; retry a busy one once before moving on. */
async function generate(key: string, models: string[], body: unknown) {
  let last = { status: 0, message: "No model answered.", model: models[0] };
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const r = await fetch(`${API}/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify(body),
      });
      const data = (await r.json().catch(() => ({}))) as { candidates?: { content?: { parts?: { text?: string }[] } }[]; error?: { message?: string } };
      if (r.ok) { lastGood = model; return { ok: true as const, model, data }; }
      last = { status: r.status, message: data.error?.message ?? `Gemini returned ${r.status}`, model };
      if (!BUSY.has(r.status)) return { ok: false as const, ...last }; // a real error: don't hide it behind fallbacks
      if (attempt === 0) await sleep(900);
    }
  }
  return { ok: false as const, ...last, message: `All Gemini models are busy right now (${last.message}) Try again in a minute.` };
}

function readBody(req: IncomingMessage, limit = 12 * 1024 * 1024): Promise<string> {
  return new Promise((res, rej) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => { size += c.length; if (size > limit) { rej(new Error("Image too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => res(Buffer.concat(chunks).toString("utf8")));
    req.on("error", rej);
  });
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
}

/* ---------- disassembly guide ---------- */

const GUIDE_PROMPT = (device: string) => `You write safe, step-by-step disassembly guides so people in Ontario can take apart old electronics to reuse working parts and recycle the rest properly.

The device and its parts (ids in brackets) are:
${device}

Write a guide for a careful beginner with household tools.

SAFETY RULES (follow strictly):
- If the device has dangerous internals for a beginner (CRT screen, microwave oven, large power supplies or capacitors, mains-voltage internals like PSUs or TVs, anything with a swollen battery, large lithium packs like e-bikes, or laptops whose glued packs must be pried), set safe_to_open to false, explain why in stop_reason, and give only 1 to 3 safe external steps (unplug, remove external batteries or cables, wipe data) ending with "take it whole to a depot".
- Always start with: unplug / power off; remove removable batteries; back up and wipe personal data if it stores any.
- Near lithium batteries: plastic tools only, never puncture, bend, heat strongly or cut them. Disconnect the battery connector before touching the board. If a battery is glued and resists, stop and leave it in place for the depot.
- Never tell people to desolder, cut cables under power, or open sealed high-voltage parts.
- It is always fine to stop early: depots accept whole devices.

STEPS:
- 4 to 9 steps, in real disassembly order, from the outside in.
- Each step: a short title, a plain-language instruction (2 to 3 sentences, mention the exact tool), the part ids that come free in that step (part_ids, may be empty), an optional tip and an optional warning.
- Use only the ids listed above in part_ids. Every part should come free in some step unless it is unsafe to remove.

Also give: difficulty (easy / medium / hard), estimated minutes, the tools list, 2 to 4 safety notes, and a one-paragraph finish note saying what to do with the reuse, recycle and hazardous piles.
Plain language, no marketing.`;

const GUIDE_SCHEMA = S("OBJECT", {
  properties: {
    safe_to_open: S("BOOLEAN"),
    stop_reason: S("STRING"),
    difficulty: S("STRING", { enum: ["easy", "medium", "hard"] }),
    minutes: S("NUMBER"),
    tools: S("ARRAY", { items: S("STRING") }),
    safety: S("ARRAY", { items: S("STRING") }),
    steps: S("ARRAY", {
      items: S("OBJECT", {
        properties: {
          title: S("STRING"), instruction: S("STRING"),
          part_ids: S("ARRAY", { items: S("STRING") }),
          tip: S("STRING"), warning: S("STRING"),
        },
        required: ["title", "instruction", "part_ids"],
      }),
    }),
    finish: S("STRING"),
  },
  required: ["safe_to_open", "difficulty", "minutes", "tools", "safety", "steps", "finish"],
});

type GuideReq = { teardown?: { name?: string; model_guess?: string; safety?: string; parts?: { id: string; name: string; fate: string; where: string; material?: string }[] } };

async function handleGuide(req: IncomingMessage, res: ServerResponse, key: string, env: Record<string, string>) {
  const { teardown } = JSON.parse(await readBody(req, 200_000)) as GuideReq;
  if (!teardown?.name || !teardown.parts?.length) return send(res, 400, { error: "bad_request", message: "Scan a device first." });
  const device = [
    `Device: ${teardown.name}${teardown.model_guess ? ` (${teardown.model_guess})` : ""}`,
    teardown.safety ? `Known hazards: ${teardown.safety}` : "",
    ...teardown.parts.map((p) => `- [${p.id}] ${p.name}: ${p.fate}, ${p.where}${p.material ? `, ${p.material}` : ""}`),
  ].filter(Boolean).join("\n");
  const models = await modelPool(key, env.GEMINI_MODEL || undefined);
  const out = await generate(key, models, {
    contents: [{ role: "user", parts: [{ text: GUIDE_PROMPT(device) }] }],
    generationConfig: { responseMimeType: "application/json", responseSchema: GUIDE_SCHEMA, temperature: 0.3 },
  });
  if (!out.ok) return send(res, 502, { error: BUSY.has(out.status) ? "busy" : "gemini", message: out.message, model: out.model });
  const text = out.data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  try { return send(res, 200, { model: out.model, guide: JSON.parse(text) }); }
  catch { return send(res, 502, { error: "parse", message: "The guide from Gemini wasn't valid JSON. Try again.", model: out.model }); }
}

export function teardownApi(env: Record<string, string>): Plugin {
  const handler = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const isGuide = req.url?.startsWith("/api/guide");
    if (!req.url?.startsWith("/api/teardown") && !isGuide) return next();
    if (req.method !== "POST") return send(res, 405, { error: "Use POST" });
    const key = env.GEMINI_API_KEY;
    if (!key) return send(res, 501, { error: "no_key", message: "Add GEMINI_API_KEY to recircuit-web/.env.local and restart the dev server." });
    if (isGuide) {
      try { return await handleGuide(req, res, key, env); }
      catch (e) { return send(res, 500, { error: "server", message: (e as Error).message }); }
    }
    try {
      const { image } = JSON.parse(await readBody(req)) as { image?: string };
      const m = image?.match(/^data:(image\/[a-z+]+);base64,(.+)$/);
      if (!m) return send(res, 400, { error: "bad_image", message: "Send a JPEG or PNG image." });
      const models = await modelPool(key, env.GEMINI_MODEL || undefined);
      const out = await generate(key, models, {
        contents: [{ role: "user", parts: [{ text: PROMPT }, { inlineData: { mimeType: m[1], data: m[2] } }] }],
        generationConfig: { responseMimeType: "application/json", responseSchema: SCHEMA, temperature: 0.3 },
      });
      if (!out.ok) return send(res, 502, { error: BUSY.has(out.status) ? "busy" : "gemini", message: out.message, model: out.model });
      const { model, data } = out;
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
      let teardown: unknown;
      try { teardown = JSON.parse(text); } catch { return send(res, 502, { error: "parse", message: "Gemini's answer wasn't valid JSON. Try again.", model }); }
      return send(res, 200, { model, teardown });
    } catch (e) {
      return send(res, 500, { error: "server", message: (e as Error).message });
    }
  };
  return {
    name: "recircuit-teardown-api",
    configureServer(server) { server.middlewares.use(handler); },
    configurePreviewServer(server) { server.middlewares.use(handler); },
  };
}
