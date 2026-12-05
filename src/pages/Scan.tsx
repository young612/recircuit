import { useEffect, useRef, useState, type CSSProperties } from "react";
import { PartsModel3D, type ModelControls } from "../components/PartsModel3D";
import { Phone } from "@lucasmarkes/hairline/react";
import { HandDock } from "../hands/HandDock";
import { Button, Icon, Segmented } from "../components/ui";
import { openCamera, stopStream } from "../camera";
import { useStore } from "../store";
import { startMesh, useDeviceMesh } from "../mesh";
import { analyzePhoto, FATE, SAMPLE_TEARDOWNS, TeardownError, type Fate } from "../teardown";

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
  const [over, setOver] = useState(false); // a file is being dragged over the viewer
  const fileInput = useRef<HTMLInputElement>(null);
  const td = s.teardown;
  const { state: meshState, mesh } = useDeviceMesh(td?.meshKey);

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
      t.meshKey = `m${Date.now()}`;
      setTeardown(t);
      void startMesh(t.meshKey, dataUrl); // the real 3D shape, from Modly; the estimate shows until it's ready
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

  const useSample = (d: keyof typeof SAMPLE_TEARDOWNS) => {
    stopCam();
    setErr(null); setSel(null); setPhoto(null);
    setTeardown(SAMPLE_TEARDOWNS[d]);
    setView("model");
    setStage("result");
  };

  const counts = (f: Fate) => td?.parts.filter((p) => p.fate === f).length ?? 0;
  const part = td?.parts.find((p) => p.id === sel) ?? null;

  const busy = stage === "analyzing";
  const status =
    stage === "camera" ? { cls: "bg-ok/15 text-ok", t: "Live camera" }
    : busy ? { cls: "bg-cu-soft text-cu", t: `Looking · ${elapsed}s` }
    : td ? { cls: "bg-ok/15 text-ok", t: td.source === "sample" ? "Sample" : "Identified" }
    : { cls: "bg-raise text-muted", t: "Waiting" };
  const total = td?.parts.length ?? 0;
  const tone = (f: Fate) => ({ "--c": FATE[f].color }) as CSSProperties;

  return (
    <div className="page-in grid grid-cols-[minmax(0,1fr)] lg:h-screen lg:grid-cols-[minmax(0,1fr)_420px]">
      <HandDock mode={stage === "camera" ? "capture" : stage === "result" && view === "model" ? "model" : "idle"} controls={modelControls} onCapture={capture} />
      <input ref={fileInput} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ""; }} />

      {/* stage: camera → analysis → 3D, with glass panels floating over it */}
      <section
        className="relative h-[78vh] min-w-0 overflow-hidden bg-[radial-gradient(ellipse_at_50%_45%,#262626,#1b1b1b_70%)] lg:h-auto"
        onDragOver={(e) => { if (busy) return; e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) onFile(e.dataTransfer.files?.[0]); }}
      >
        {stage === "empty" && (
          <div className="absolute inset-5 flex flex-col items-center justify-center px-6 text-center dropzone" data-over={over}>
            {/* hairline: a phone that opens into glass, board, battery and shell as the pointer moves */}
            <div className="w-[min(240px,55vw)]"><Phone theme="dark" play intensity={0.75} label="A phone opening into its layers" /></div>
            <h1 className="mt-8 max-w-xl text-[clamp(34px,4.6vw,52px)] font-semibold leading-[1.04] tracking-[-0.04em]">
              Show us anything with a circuit in it. <span className="text-muted">We'll take it apart.</span>
            </h1>
            <p className="mt-4 max-w-md text-[16px] leading-relaxed text-[#d4d4d8]">Any electronic device works: laptops, chargers, speakers, keyboards, cameras, toys, anything with a circuit. Whole device in frame, good light. Or drop a photo anywhere here.</p>
            <div className="mt-8 flex flex-wrap justify-center gap-2.5">
              <Button size="lg" onClick={startCam} arrow><Icon name="camera" />Use camera</Button>
              <Button size="lg" variant="secondary" onClick={() => fileInput.current?.click()}><Icon name="upload" />Upload a photo</Button>
            </div>
          </div>
        )}

        {stage === "camera" && (
          <>
            <video id="scan-video" ref={bindVideo} autoPlay playsInline muted className="absolute inset-0 h-full w-full object-cover" />
            <div className="pointer-events-none absolute inset-[12%]">
              {["left-0 top-0 border-l-2 border-t-2 rounded-tl-3xl", "right-0 top-0 border-r-2 border-t-2 rounded-tr-3xl", "bottom-0 left-0 border-b-2 border-l-2 rounded-bl-3xl", "bottom-0 right-0 border-b-2 border-r-2 rounded-br-3xl"].map((c) => (
                <span key={c} className={`absolute h-10 w-10 border-white/80 ${c}`} />
              ))}
            </div>
            <div className="glass absolute bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-3 !rounded-full py-2 pl-2 pr-5">
              <button type="button" onClick={capture} aria-label="Capture" className="grid h-12 w-12 place-items-center rounded-full bg-ink transition-transform active:scale-90">
                <span className="h-9 w-9 rounded-full border-2 border-shell" />
              </button>
              <span className="text-[13.5px] text-[#d4d4d8]">Tap to capture, or pinch and hold in the hand camera</span>
            </div>
          </>
        )}

        {busy && photo && (
          <>
            <img src={photo} alt="Your device" className="absolute inset-0 h-full w-full object-contain p-10 opacity-60" />
            <div className="scan-loop pointer-events-none absolute inset-x-10 top-0 h-full">
              <div className="h-px w-full bg-gradient-to-r from-transparent via-cu to-transparent shadow-[0_0_18px_2px_rgb(240_116_62/0.6)]" />
            </div>
            <div className="glass absolute bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-3 !rounded-full px-5 py-3 text-[14px]">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-cu border-t-transparent" />
              Gemini is taking it apart… <span className="font-mono text-muted">{elapsed}s</span>
              {elapsed > 20 && <span className="text-muted">· trying a backup model</span>}
            </div>
          </>
        )}

        {stage === "result" && td && (
          <>
            {view === "photo" && photo
              ? <img src={photo} alt="Your device" className="absolute inset-0 h-full w-full object-contain p-10" />
              : <div className="absolute inset-0"><PartsModel3D teardown={td} mesh={mesh} explode={explode} selected={sel} show={show} coded={coded} onPick={setSel} controlsRef={modelControls} /></div>}

            {/* real-mesh status, bottom centre of the stage */}
            {view === "model" && meshState && meshState.status !== "done" && (
              <div className="glass absolute bottom-[88px] left-1/2 flex -translate-x-1/2 items-center gap-2.5 !rounded-full px-4 py-2 text-[13px]" title={meshState.message}>
                {meshState.status === "queued" || meshState.status === "running" ? (
                  <>
                    <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-cu border-t-transparent" />
                    Building the real 3D shape <span className="font-mono text-muted">{Math.round(meshState.progress * 100)}%</span>
                  </>
                ) : meshState.status === "off" ? (
                  <span className="text-muted">Estimated shape · open Modly for a real 3D mesh</span>
                ) : (
                  <span className="text-muted">Estimated shape · {meshState.message?.slice(0, 80) ?? "mesh failed"}</span>
                )}
              </div>
            )}

            {/* KPI glass, top left: like Plume's "1 plume today" card */}
            <div className="glass absolute left-[18px] top-[18px] flex w-[300px] max-w-[calc(100%-36px)] flex-col gap-2 px-[18px] py-4">
              <p className="flex items-center gap-2 text-[13px] font-medium text-muted">
                {td.source === "sample" && <span className="rounded-full border border-dashed border-muted px-[7px] py-px text-[11px]">Sample</span>}
                <span className="truncate">{td.name}</span>
              </p>
              <div className="kpi-big">{total}<span>parts found</span></div>
              <div className="share-bar">
                {FATES.map((f) => <i key={f} style={{ width: `${(counts(f) / Math.max(1, total)) * 100}%`, background: FATE[f].color, opacity: show[f] ? 1 : 0.25 }} />)}
              </div>
              <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-muted">
                {FATES.map((f) => (
                  <li key={f}>
                    <button type="button" onClick={() => setShow({ ...show, [f]: !show[f] })} aria-pressed={show[f]}
                      className={`inline-flex items-center gap-1.5 tabular-nums hover:text-text ${show[f] ? "" : "line-through opacity-50"}`}>
                      <i className="inline-block h-2 w-2 rounded-full" style={{ background: FATE[f].color }} />{FATE[f].label} {counts(f)}
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            {/* view switches, top right: like Plume's legend glass */}
            <div className="absolute bottom-[86px] right-[18px] flex flex-col items-end gap-2 sm:bottom-auto sm:top-[18px]">
              {photo && <Segmented value={view} onChange={setView} options={[{ value: "model", label: "3D model" }, { value: "photo", label: "Photo" }]} />}
              {view === "model" && <Segmented value={coded ? "fate" : "real"} onChange={(v) => setCoded(v === "fate")} options={[{ value: "real", label: "Realistic" }, { value: "fate", label: "By fate" }]} />}
            </div>

            {/* explode timeline, bottom centre: like Plume's season strip */}
            {view === "model" && (
              <div className="glass absolute bottom-[22px] left-1/2 flex w-[min(560px,calc(100%-40px))] -translate-x-1/2 items-center gap-3 !rounded-full py-2 pl-2 pr-5">
                <span className="rounded-full bg-raise px-3.5 py-2 text-[13px] font-medium">Explode</span>
                <input type="range" className="ink-range flex-1" min={0} max={100} value={explode * 100} style={{ "--fill": `${explode * 100}%` } as CSSProperties}
                  onChange={(e) => setExplode(+e.target.value / 100)} aria-label="Explode the model" />
                <span className="w-10 text-right font-mono text-[12px] text-muted">{Math.round(explode * 100)}%</span>
              </div>
            )}
          </>
        )}

        {err && (
          <div className="glass rise absolute left-1/2 top-[18px] z-10 flex w-[min(520px,calc(100%-36px))] -translate-x-1/2 gap-3 p-4">
            <Icon name="warn" className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
            <div className="flex-1">
              <p className="text-[13.5px] leading-relaxed text-warn">{err.msg}</p>
              {err.code === "no_key" && <p className="mt-1 text-[12.5px] text-muted">Meanwhile, the sample phone and mouse show exactly how it works.</p>}
              {photo && err.code !== "no_key" && err.code !== "not_electronic" && <div className="mt-2"><Button size="sm" variant="secondary" onClick={() => analyze(photo)}>Try again</Button></div>}
            </div>
            <button type="button" onClick={() => setErr(null)} aria-label="Dismiss" className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-muted hover:bg-raise hover:text-text"><Icon name="close" className="h-3.5 w-3.5" /></button>
          </div>
        )}
      </section>

      {/* deck: Plume's docked panel with numbered steps */}
      <aside className="flex min-h-0 flex-col border-t border-line bg-shell lg:h-screen lg:border-l lg:border-t-0">
        <header className="flex items-center justify-between gap-3 px-5 py-4">
          <h2 className="text-[15px] font-semibold">Scan</h2>
          <span className={`pill ${status.cls}`}>{status.t}</span>
        </header>

        <div className="thin-scroll flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-4 pb-4">
          {/* 1: show it */}
          <div className="step">
            <header className="flex items-center gap-2.5">
              <span className="step-n">1</span>
              <h3 className="flex-1 text-[15px] font-semibold tracking-[-0.01em]">Show a device</h3>
              <span className="text-[12px] text-muted">camera or photo</span>
            </header>
            <div className="flex flex-wrap gap-2">
              {stage === "camera" ? (
                <>
                  <Button size="sm" onClick={capture}><Icon name="scan" className="h-3.5 w-3.5" />Capture</Button>
                  <Button size="sm" variant="ghost" className="!bg-shell" onClick={() => { stopCam(); setStage(td ? "result" : "empty"); }}>Cancel</Button>
                </>
              ) : (
                <>
                  <Button size="sm" variant={td ? "secondary" : "primary"} className={td ? "!bg-shell hover:!bg-line" : ""} onClick={startCam} disabled={busy}><Icon name="camera" className="h-3.5 w-3.5" />{td ? "Scan another" : "Use camera"}</Button>
                  <Button size="sm" variant="secondary" className="!bg-shell hover:!bg-line" onClick={() => fileInput.current?.click()} disabled={busy}><Icon name="upload" className="h-3.5 w-3.5" />Upload</Button>
                </>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted">
              No device handy? Try a sample:
              {(["phone", "mouse", "laptop", "case"] as const).map((d) => (
                <button key={d} type="button" onClick={() => useSample(d)} disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-full bg-shell px-2.5 py-1 text-[#d4d4d8] hover:bg-line hover:text-text disabled:opacity-45">
                  <Icon name={d} className="h-3 w-3" />{{ phone: "old phone", mouse: "wired mouse", laptop: "laptop", case: "earbud case" }[d]}
                </button>
              ))}
            </div>
          </div>

          {/* 2: what it is */}
          <div className={`step ${td || busy ? "" : "opacity-60"}`}>
            <header className="flex items-center gap-2.5">
              <span className={`step-n ${td || busy ? "" : "dim"}`}>2</span>
              <h3 className="flex-1 text-[15px] font-semibold tracking-[-0.01em]">What it is</h3>
              <span className="text-[12px] text-muted">{td ? (td.source === "sample" ? "sample teardown" : td.model ?? "Gemini") : "Gemini"}</span>
            </header>
            {busy ? (
              <div className="space-y-2">
                <div className="h-6 w-2/3 animate-pulse rounded-md bg-shell" />
                <div className="h-4 w-full animate-pulse rounded bg-shell" />
                <div className="h-4 w-4/5 animate-pulse rounded bg-shell" />
              </div>
            ) : td ? (
              <>
                <div className="verdict">
                  <strong className="text-[16px] font-semibold tracking-[-0.01em]">{td.name}</strong>
                  {td.model_guess && <small className="text-[12px] text-muted">{td.model_guess}</small>}
                </div>
                <div className="facts-row">
                  <span><b>{Math.round(td.confidence * 100)}%</b> sure</span>
                  <span><b>{total}</b> parts</span>
                  <span><b>{td.parts.filter((p) => p.where === "inside").length}</b> likely inside</span>
                </div>
                <p className="text-[13px] leading-relaxed text-[#d4d4d8]">{td.summary}</p>
                {td.safety && (
                  <p className="flex gap-2 rounded-xl bg-warn-soft px-3 py-2.5 text-[12.5px] leading-relaxed text-warn">
                    <Icon name="warn" className="mt-0.5 h-3.5 w-3.5 shrink-0" />{td.safety}
                  </p>
                )}
              </>
            ) : (
              <p className="text-[13px] leading-relaxed text-muted">Gemini names the device and every part: the ones you can see and the ones almost certainly inside.</p>
            )}
          </div>

          {/* 3: every part */}
          <div className={`step ${td ? "" : "opacity-60"}`}>
            <header className="flex items-center gap-2.5">
              <span className={`step-n ${td ? "" : "dim"}`}>3</span>
              <h3 className="flex-1 text-[15px] font-semibold tracking-[-0.01em]">Every part, sorted</h3>
              {td && <span className="text-[12px] text-muted">click to open</span>}
            </header>
            {!td ? (
              <ul className="flex flex-col gap-1.5">
                {FATES.map((f) => (
                  <li key={f} className="flex items-center gap-2.5 rounded-xl bg-shell px-3 py-2.5 text-[13px]">
                    <span className="h-2 w-2 rounded-full" style={{ background: FATE[f].color }} />
                    <span className="font-medium">{FATE[f].label}</span>
                    <span className="text-muted">{FATE[f].hint}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex flex-col gap-3">
                {FATES.filter((f) => counts(f) > 0).map((f) => (
                  <div key={f}>
                    <div className="mb-1.5 flex items-center gap-2 px-1 text-[12.5px] font-semibold" style={{ color: FATE[f].color }}>
                      {FATE[f].label} <span className="font-mono normal-case tracking-normal text-muted">{counts(f)}</span>
                      <span className="ml-auto text-[11.5px] font-normal normal-case tracking-normal text-muted">{FATE[f].hint}</span>
                    </div>
                    <ul className="overflow-hidden rounded-[14px] bg-shell">
                      {td.parts.filter((p) => p.fate === f).map((p) => {
                        const open = sel === p.id;
                        return (
                          <li key={p.id} className="border-b border-raise last:border-b-0">
                            <button type="button" onClick={() => setSel(open ? null : p.id)} aria-expanded={open}
                              className={`flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors ${open ? "bg-[#1f1f1f]" : "hover:bg-[#1f1f1f]"}`}>
                              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: FATE[f].color, boxShadow: open ? `0 0 10px ${FATE[f].color}` : undefined }} />
                              <span className="flex-1 text-[13.5px]">{p.name}</span>
                              <span className="text-[11.5px] text-muted">{p.where === "inside" ? "inside" : "visible"}</span>
                              <Icon name="chevron" className="chev h-3.5 w-3.5 text-muted" />
                            </button>
                            <div className="expand" data-open={open}>
                              <div>
                                <dl className="verdict mx-3 mb-3 !gap-1.5 text-[12.5px] leading-relaxed" style={tone(f)}>
                                  <div><dt className="inline text-muted">Why · </dt><dd className="inline text-[#d4d4d8]">{p.why}</dd></div>
                                  {p.material && <div><dt className="inline text-muted">Material · </dt><dd className="inline text-[#d4d4d8]">{p.material}</dd></div>}
                                  {p.reuse_idea !== "none" && <div><dt className="inline text-muted">Reuse idea · </dt><dd className="inline text-ok">{p.reuse_idea}</dd></div>}
                                  {p.test !== "none" && <div><dt className="inline text-muted">Check it · </dt><dd className="inline text-[#d4d4d8]">{p.test}</dd></div>}
                                </dl>
                              </div>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-line px-5 py-3.5">
          <span className="min-w-0 truncate text-[12.5px] text-muted">{part ? part.name : td ? "Layout is an estimate, not a scan." : "Then see where each part goes."}</span>
          <span className="flex shrink-0 gap-2">
            <Button size="sm" variant="secondary" href="#/app/place">Drop-off map</Button>
            {td && <Button size="sm" href="#/app/guide" arrow>Take it apart</Button>}
          </span>
        </footer>
      </aside>
    </div>
  );
}
