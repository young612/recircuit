import { useEffect, useRef, useState } from "react";
import { PartsModel3D, type ModelControls } from "../components/PartsModel3D";
import { HandDock } from "../hands/HandDock";
import { Button, PageHead, Segmented } from "../components/ui";
import { openCamera, stopStream } from "../camera";
import { useStore } from "../store";
import { analyzePhoto, FATE, SAMPLE_TEARDOWNS, TeardownError, type Fate } from "../teardown";
import { Corners } from "./Landing";

type Stage = "empty" | "camera" | "analyzing" | "result";
const FATES: Fate[] = ["reuse", "recycle", "hazardous"];

export function Scan() {
  const { s, setTeardown } = useStore();
  const [stage, setStage] = useState<Stage>(s.teardown ? "result" : "empty");
  const [photo, setPhoto] = useState<string | null>(null);
  const [view, setView] = useState<"model" | "photo">("model");
  const [err, setErr] = useState<{ msg: string; code?: string } | null>(null);
  const [explode, setExplode] = useState(0.55);
  const [sel, setSel] = useState<string | null>(null);
  const [show, setShow] = useState<Record<Fate, boolean>>({ reuse: true, recycle: true, hazardous: true });
  const [coded, setCoded] = useState(false); // realistic materials by default; tap to paint by fate
  const stream = useRef<MediaStream | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const td = s.teardown;

  // seconds counter while Gemini works (busy models can take 30s+)
  useEffect(() => {
    if (stage !== "analyzing") return;
    setElapsed(0);
    const t = setInterval(() => setElapsed((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [stage]);

  const stopCam = () => { stopStream(stream.current); stream.current = null; };
  useEffect(() => stopCam, []);
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);
  const bindVideo = (el: HTMLVideoElement | null) => {
    if (el && stream.current && el.srcObject !== stream.current) { el.srcObject = stream.current; el.play().catch(() => {}); }
    if (el !== videoEl) setVideoEl(el);
  };

  // the docked mini camera drives the 3D model through this
  const modelControls = useRef<ModelControls | null>(null);

  const startCam = async () => {
    setErr(null);
    try {
      stopCam();
      stream.current = await openCamera("environment");
      setStage("camera");
    } catch (e) { setErr({ msg: (e as Error).message, code: "camera" }); }
  };

  const analyze = async (dataUrl: string) => {
    setPhoto(dataUrl);
    setErr(null);
    setSel(null);
    setStage("analyzing");
    try {
      const t = await analyzePhoto(dataUrl);
      if (!t.is_electronic || t.parts.length === 0) {
        setErr({ msg: `That looks like ${t.name ? `a ${t.name.toLowerCase()}` : "something without electronics"}. Try a device with a circuit in it.`, code: "not_electronic" });
        setStage(td ? "result" : "empty");
        return;
      }
      setTeardown(t);
      setView("model");
      setStage("result");
    } catch (e) {
      const te = e as TeardownError;
      setErr({ msg: te.message, code: te.code });
      setStage(td ? "result" : "empty");
    }
  };

  const capture = () => {
    const v = document.querySelector<HTMLVideoElement>("#scan-video");
    if (!v || !v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext("2d")!.drawImage(v, 0, 0);
    stopCam();
    analyze(c.toDataURL("image/jpeg", 0.9));
  };

  const onFile = (f?: File) => {
    if (!f) return;
    stopCam();
    const r = new FileReader();
    r.onload = () => analyze(r.result as string);
    r.readAsDataURL(f);
  };

  const useSample = (d: "phone" | "mouse") => {
    stopCam();
    setErr(null); setSel(null); setPhoto(null);
    setTeardown(SAMPLE_TEARDOWNS[d]);
    setView("model");
    setStage("result");
  };

  const counts = (f: Fate) => td?.parts.filter((p) => p.fate === f).length ?? 0;
  const part = td?.parts.find((p) => p.id === sel) ?? null;

  return (
    <div className="page-in">
      <HandDock mode={stage === "camera" ? "capture" : stage === "result" && view === "model" ? "model" : "idle"} controls={modelControls} onCapture={capture} />
      <PageHead
        title="Show us anything with a circuit in it."
        sub="Point your camera at an old device. Gemini identifies it and takes it apart into a 3D model, coloured by what to reuse, recycle, or handle with care."
        aside={
          <div className="flex items-center gap-2 text-[13px] text-text/45">
            No device handy? Try a sample:
            <Button size="sm" variant="secondary" onClick={() => useSample("phone")}>Phone</Button>
            <Button size="sm" variant="secondary" onClick={() => useSample("mouse")}>Mouse</Button>
          </div>
        }
      />

      <div className="mt-8 grid gap-4 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        {/* left: camera → analysis → 3D */}
        <section className="flex flex-col overflow-hidden rounded-xl border border-text/10 bg-well">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-text/[0.07] px-4 py-2.5">
            {stage === "result" && photo ? (
              <Segmented value={view} onChange={setView} options={[{ value: "model", label: "3D model" }, { value: "photo", label: "Photo" }]} />
            ) : (
              <span className="font-mono text-[12px] text-text/45">
                {stage === "camera" ? "live camera" : stage === "analyzing" ? "gemini is looking…" : stage === "result" ? `3D model · ${td?.source === "sample" ? "sample" : td?.model ?? "gemini"}` : "no device yet"}
              </span>
            )}
            <div className="flex items-center gap-1">
              {stage === "camera" ? (
                <>
                  <Button size="sm" variant="ghost" onClick={() => { stopCam(); setStage(td ? "result" : "empty"); }}>Cancel</Button>
                  <Button size="sm" onClick={capture}>Capture</Button>
                </>
              ) : (
                <Button size="sm" variant={stage === "result" ? "ghost" : "secondary"} onClick={startCam} disabled={stage === "analyzing"}>{stage === "result" ? "Scan another" : "Use camera"}</Button>
              )}
              <label className={`inline-flex h-8 cursor-pointer items-center rounded-lg px-3 text-[13px] font-medium text-text/65 hover:bg-text/[0.06] hover:text-text ${stage === "analyzing" ? "pointer-events-none opacity-40" : ""}`}>
                Take or upload photo
                <input type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />
              </label>
            </div>
          </div>

          <div className="relative min-h-[520px] flex-1">
            <Corners />

            {stage === "empty" && (
              <div className="absolute inset-0 flex flex-col items-center justify-center px-8 text-center">
                <div className="font-display text-[40px] leading-tight">Show a device</div>
                <p className="mt-2 max-w-sm text-[14px] leading-relaxed text-text/55">A phone, a mouse, a router, a game controller, a remote: anything electronic. Whole device in frame, good light. A close-up of the label helps.</p>
                <div className="mt-6 flex gap-2">
                  <Button onClick={startCam} arrow>Use camera</Button>
                </div>
              </div>
            )}

            {stage === "camera" && (
              <>
                <video id="scan-video" ref={bindVideo} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" />
                <div className="absolute inset-x-0 bottom-5 flex justify-center">
                  <span className="rounded-full border border-text/10 bg-shell/80 px-4 py-2 font-mono text-[12px] text-text/70 backdrop-blur">Press Capture, or pinch and hold in the hand-tracking camera</span>
                </div>
              </>
            )}

            {stage === "analyzing" && photo && (
              <>
                <img src={photo} alt="Your device" className="absolute inset-0 h-full w-full object-contain p-6 opacity-70" />
                <div className="scan-loop pointer-events-none absolute inset-x-6 top-0 h-full">
                  <div className="h-px w-full bg-gradient-to-r from-transparent via-cu to-transparent shadow-[0_0_18px_2px_rgb(217_140_95/0.6)]" />
                </div>
                <div className="absolute inset-x-0 bottom-6 flex justify-center">
                  <span className="rounded-full border border-text/10 bg-shell/85 px-4 py-2 font-mono text-[12px] text-text/70 backdrop-blur">
                    Gemini is taking it apart… {elapsed}s{elapsed > 20 ? " · busy right now, trying a backup model" : ""}
                  </span>
                </div>
              </>
            )}

            {stage === "result" && td && (
              view === "photo" && photo ? (
                <img src={photo} alt="Your device" className="absolute inset-0 h-full w-full object-contain p-6" />
              ) : (
                <>
                  <div className="absolute inset-0"><PartsModel3D teardown={td} explode={explode} selected={sel} show={show} coded={coded} onPick={setSel} controlsRef={modelControls} /></div>
                  <div className="absolute inset-x-4 bottom-4 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-xl border border-text/10 bg-shell/80 px-4 py-3 backdrop-blur-md">
                    <label className="flex min-w-[200px] flex-1 items-center gap-3 text-[13px] text-text/60">
                      Explode
                      <input type="range" min={0} max={100} value={explode * 100} onChange={(e) => setExplode(+e.target.value / 100)} />
                    </label>
                    <button type="button" onClick={() => setCoded(!coded)}
                      className={`h-7 rounded-full px-3 text-[12px] ring-1 transition-colors ${coded ? "bg-text/10 text-text ring-text/25" : "text-text/60 ring-text/12 hover:text-text"}`}>
                      {coded ? "Realistic" : "Colour by fate"}
                    </button>
                    <div className="flex gap-1.5">
                      {FATES.map((f) => (
                        <button key={f} type="button" onClick={() => setShow({ ...show, [f]: !show[f] })}
                          className={`flex h-7 items-center gap-2 rounded-full px-3 text-[12px] ring-1 transition-opacity ${show[f] ? "ring-text/15" : "opacity-40 ring-text/10"}`}>
                          <span className="h-2 w-2 rounded-full" style={{ background: FATE[f].color }} />
                          {FATE[f].label} <span className="font-mono text-text/45">{counts(f)}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  <span className="pointer-events-none absolute right-5 top-4 font-mono text-[11px] text-text/35">drag or pinch to turn · click a part</span>
                </>
              )
            )}

            {err && (
              <div className="absolute inset-x-4 top-4 z-10 rounded-lg border border-warn/30 bg-shell/95 p-4 backdrop-blur">
                <p className="text-[13px] leading-relaxed text-warn">{err.msg}</p>
                {err.code === "no_key" && <p className="mt-1 text-[12px] text-text/50">Meanwhile, the sample phone and mouse show exactly how it works.</p>}
                <div className="mt-2 flex gap-2">
                  {photo && err.code !== "no_key" && err.code !== "not_electronic" && <Button size="sm" variant="secondary" onClick={() => analyze(photo)}>Try again</Button>}
                  <Button size="sm" variant="ghost" onClick={() => setErr(null)}>Dismiss</Button>
                </div>
              </div>
            )}
          </div>
        </section>

        {/* right: what it is, and every part */}
        <section className="flex max-h-[760px] flex-col rounded-xl border border-text/10 bg-raise/40">
          {stage === "analyzing" ? (
            <div className="space-y-4 p-6">
              <div className="font-mono text-[12px] text-cu">analyzing your photo</div>
              <div className="h-8 w-2/3 animate-pulse rounded-md bg-text/[0.07]" />
              <div className="h-4 w-full animate-pulse rounded bg-text/[0.05]" />
              <div className="h-4 w-5/6 animate-pulse rounded bg-text/[0.05]" />
              <div className="grid grid-cols-3 gap-2 pt-2">{[0, 1, 2].map((i) => <div key={i} className="h-16 animate-pulse rounded-lg bg-text/[0.05]" />)}</div>
              {[0, 1, 2, 3, 4].map((i) => <div key={i} className="h-9 animate-pulse rounded bg-text/[0.04]" />)}
            </div>
          ) : !td ? (
            <div className="space-y-6 p-6">
              <h2 className="font-display text-[30px] leading-tight">How it works</h2>
              {[
                ["01", "Show it", "Camera or photo. Any electronic device works."],
                ["02", "Gemini takes it apart", "It names the device and lists the parts you can see and the ones that are almost certainly inside."],
                ["03", "See every part in 3D", "Green parts can be reused, copper parts go to recycling, amber parts need careful handling."],
              ].map(([n, t, b]) => (
                <div key={n} className="flex gap-4">
                  <span className="font-mono text-[12px] text-cu">{n}</span>
                  <div><div className="text-[15px] font-medium">{t}</div><p className="mt-0.5 text-[13px] leading-relaxed text-text/55">{b}</p></div>
                </div>
              ))}
            </div>
          ) : (
            <>
              <div className="border-b border-text/[0.07] p-5">
                <div className="flex items-center justify-between font-mono text-[12px] text-text/45">
                  <span>{td.source === "sample" ? "sample teardown" : `identified by ${td.model ?? "Gemini"}`}</span>
                  <span>{Math.round(td.confidence * 100)}% sure</span>
                </div>
                <h2 className="mt-1 font-display text-[32px] leading-tight">{td.name}</h2>
                {td.model_guess && <p className="text-[13px] text-text/50">{td.model_guess}</p>}
                <p className="mt-2 text-[14px] leading-relaxed text-text/65">{td.summary}</p>
                <div className="mt-3 h-1 overflow-hidden rounded-full bg-text/10"><div className="h-full rounded-full bg-cu" style={{ width: `${td.confidence * 100}%` }} /></div>
                <div className="mt-4 grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-text/10 bg-text/10">
                  {FATES.map((f) => (
                    <div key={f} className="bg-shell/80 px-3 py-2.5">
                      <div className="font-display text-[28px] leading-none" style={{ color: FATE[f].color }}>{counts(f)}</div>
                      <div className="mt-1 text-[12px] text-text/55">{FATE[f].label}</div>
                    </div>
                  ))}
                </div>
                {td.safety && <p className="mt-3 rounded-lg border border-warn/25 bg-warn/[0.06] px-3 py-2 text-[12px] leading-relaxed text-warn/90">{td.safety}</p>}
              </div>

              <ul className="flex-1 overflow-y-auto">
                {FATES.filter((f) => counts(f) > 0).map((f) => (
                  <li key={f}>
                    <div className="sticky top-0 z-[1] flex items-center gap-2 border-b border-text/[0.07] bg-[#101012] px-5 py-2 text-[12px]">
                      <span className="h-2 w-2 rounded-full" style={{ background: FATE[f].color }} />
                      <span className="font-medium">{FATE[f].label}</span>
                      <span className="text-text/40">· {FATE[f].hint}</span>
                    </div>
                    {td.parts.filter((p) => p.fate === f).map((p) => {
                      const open = sel === p.id;
                      return (
                        <div key={p.id} className="border-b border-text/[0.05]">
                          <button type="button" onClick={() => setSel(open ? null : p.id)} className={`flex w-full items-center gap-3 px-5 py-2.5 text-left transition-colors ${open ? "bg-text/[0.05]" : "hover:bg-text/[0.03]"}`}>
                            <span className="flex-1 text-[14px]">{p.name}</span>
                            <span className="text-[11px] text-text/35">{p.where === "inside" ? "likely inside" : "visible"}</span>
                          </button>
                          <div className="expand" data-open={open}>
                            <div>
                              <dl className="space-y-1 px-5 pb-3 text-[13px] leading-relaxed">
                                <div><dt className="inline text-text/40">Why · </dt><dd className="inline text-text/75">{p.why}</dd></div>
                                {p.material && <div><dt className="inline text-text/40">Material · </dt><dd className="inline text-text/75">{p.material}</dd></div>}
                                {p.reuse_idea !== "none" && <div><dt className="inline text-text/40">Reuse idea · </dt><dd className="inline text-ok">{p.reuse_idea}</dd></div>}
                                {p.test !== "none" && <div><dt className="inline text-text/40">Check it · </dt><dd className="inline text-text/75">{p.test}</dd></div>}
                              </dl>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-text/[0.07] p-4">
                <span className="text-[12px] text-text/40">{part ? part.name : "Layout is an estimate, not a scan."}</span>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" href="#/app/place">Drop-off map</Button>
                  <Button size="sm" href="#/app/guide" arrow>Take it apart</Button>
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
