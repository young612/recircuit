import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";

/*
  Real 3D meshes from the scan photo, made by Modly (https://github.com/lightningpixel/modly).
  Modly is a desktop app that runs image-to-3D models (Hunyuan3D, TripoSG, Trellis2) on the local GPU
  and serves a local HTTP API. This plugin is a small bridge so the browser never talks to Modly directly
  (Modly blocks browser origins by default; server-to-server calls carry no Origin header).

    POST /api/mesh          { image: dataURL }  -> { id }
    GET  /api/mesh/:id                          -> { status, progress, step, error }
    GET  /api/mesh/:id/file                     -> the GLB

  Settings (.env.local, all optional):
    MODLY_URL      where Modly listens (default: read from Modly's api-port file, else http://127.0.0.1:8765)
    MODLY_MODEL    model id to use (default: the best installed one: Hunyuan3D, then TripoSG, then Trellis)
    MODLY_TEXTURE  "1" to also paint a texture (slower, needs more VRAM)
    MODLY_REMESH   quad | triangle | none (default none: keep the model's own mesh)
*/

function modlyBase(env: Record<string, string>) {
  if (env.MODLY_URL) return env.MODLY_URL.replace(/\/$/, "");
  const roots = [process.env.APPDATA, path.join(os.homedir(), ".config"), path.join(os.homedir(), "Library", "Application Support")].filter(Boolean) as string[];
  for (const root of roots) {
    for (const name of ["Modly", "modly"]) {
      try {
        const port = fs.readFileSync(path.join(root, name, "api-port"), "utf8").trim();
        if (/^\d+$/.test(port)) return `http://127.0.0.1:${port}`;
      } catch { /* not there */ }
    }
  }
  return "http://127.0.0.1:8765";
}

/** Every string "id" in Modly's model list, whatever shape the list has. */
function collectIds(v: unknown, out: string[] = []): string[] {
  if (Array.isArray(v)) v.forEach((x) => collectIds(x, out));
  else if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    if (typeof o.id === "string") out.push(o.id);
    for (const k of Object.keys(o)) if (k !== "id") collectIds(o[k], out);
  } else if (typeof v === "string" && /\//.test(v)) out.push(v);
  return out;
}

let chosenModel: string | null | undefined;
async function pickModel(base: string, env: Record<string, string>) {
  if (env.MODLY_MODEL) return env.MODLY_MODEL;
  if (chosenModel !== undefined) return chosenModel;
  try {
    const r = await fetch(`${base}/model/all`);
    const ids = [...new Set(collectIds(await r.json()))];
    const rank = [/hunyuan.*turbo/i, /hunyuan.*fast/i, /hunyuan/i, /triposg/i, /trellis/i];
    chosenModel = null;
    for (const re of rank) { const hit = ids.find((id) => re.test(id)); if (hit) { chosenModel = hit; break; } }
    if (!chosenModel && ids.length) chosenModel = ids[0];
  } catch { chosenModel = null; }
  return chosenModel; // null: let Modly use its default
}

function readBody(req: IncomingMessage, limit = 12 * 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => { size += c.length; if (size > limit) { reject(new Error("Image too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

const send = (res: ServerResponse, status: number, body: unknown) => {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json");
  res.end(JSON.stringify(body));
};

const jobs = new Map<string, { base: string; output?: string }>();

export function meshApi(env: Record<string, string>): Plugin {
  const handler = async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = req.url ?? "";
    if (!url.startsWith("/api/mesh")) return next();
    const base = modlyBase(env);
    try {
      // start a job
      if (req.method === "POST" && /^\/api\/mesh\/?$/.test(url)) {
        const { image } = JSON.parse(await readBody(req)) as { image?: string };
        const m = image?.match(/^data:(image\/[a-z+]+);base64,(.+)$/);
        if (!m) return send(res, 400, { error: "bad_image", message: "Send a JPEG or PNG image." });
        try {
          const h = await fetch(`${base}/health`, { signal: AbortSignal.timeout(2500) });
          if (!h.ok) throw new Error();
        } catch {
          return send(res, 503, { error: "no_modly", message: `Modly isn't running (looked at ${base}). Open the Modly app to get real 3D meshes.` });
        }
        const model = await pickModel(base, env);
        const form = new FormData();
        form.append("image", new Blob([Buffer.from(m[2], "base64")], { type: m[1] }), "scan.jpg");
        if (model) form.append("model_id", model);
        form.append("collection", "ReCircuit");
        form.append("remesh", env.MODLY_REMESH || "none");
        form.append("enable_texture", env.MODLY_TEXTURE === "1" ? "true" : "false");
        form.append("texture_resolution", "1024");
        form.append("params", "{}");
        const r = await fetch(`${base}/generate/from-image`, { method: "POST", body: form });
        const body = (await r.json().catch(() => ({}))) as { job_id?: string; detail?: unknown };
        if (!r.ok || !body.job_id) return send(res, 502, { error: "modly", message: `Modly refused the job: ${JSON.stringify(body.detail ?? body).slice(0, 300)}` });
        jobs.set(body.job_id, { base });
        return send(res, 200, { id: body.job_id, model });
      }

      const mm = url.match(/^\/api\/mesh\/([\w-]+)(\/file)?/);
      if (req.method === "GET" && mm) {
        const id = mm[1];
        const job = jobs.get(id) ?? { base };
        if (!mm[2]) {
          const r = await fetch(`${job.base}/generate/status/${id}`);
          if (!r.ok) return send(res, r.status === 404 ? 404 : 502, { status: "error", error: `Modly status ${r.status}` });
          const s = (await r.json()) as { status: string; progress?: number; step?: string; output_url?: string; error?: string };
          if (s.output_url) jobs.set(id, { ...job, output: s.output_url });
          return send(res, 200, { status: s.status, progress: s.progress ?? 0, step: s.step ?? "", error: s.error ?? null });
        }
        if (!job.output) return send(res, 409, { error: "not_ready" });
        const r = await fetch(`${job.base}${job.output.startsWith("/") ? "" : "/"}${job.output}`);
        if (!r.ok) return send(res, 502, { error: "modly", message: `Couldn't download the mesh (${r.status})` });
        const buf = Buffer.from(await r.arrayBuffer());
        res.statusCode = 200;
        res.setHeader("Content-Type", "model/gltf-binary");
        res.setHeader("Content-Length", String(buf.length));
        return res.end(buf);
      }
      return send(res, 405, { error: "Use POST /api/mesh or GET /api/mesh/:id" });
    } catch (e) {
      return send(res, 500, { error: "server", message: (e as Error).message });
    }
  };
  return {
    name: "recircuit-mesh-api",
    configureServer(server) { server.middlewares.use(handler); },
    configurePreviewServer(server) { server.middlewares.use(handler); },
  };
}
