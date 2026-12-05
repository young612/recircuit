import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Sieve } from "@lucasmarkes/hairline/react";
import { PartsModel3D } from "../components/PartsModel3D";
import { Button, DotOrb, Icon } from "../components/ui";
import { deviceKey, fetchGuide } from "../guide";
import { useStore } from "../store";
import { useDeviceMesh } from "../mesh";
import { FATE, type Fate } from "../teardown";

/*
  Take it apart, step by step (Plume layout: 3D stage with glass panels + docked deck of numbered steps).
  The 3D model follows along: the current step's parts lift out and glow, removed parts slide away.
*/

const ALL: Record<Fate, boolean> = { reuse: true, recycle: true, hazardous: true };
const FATES: Fate[] = ["reuse", "recycle", "hazardous"];
const tone = (c: string) => ({ "--c": c }) as CSSProperties;

export function Guide() {
  const { s, setGuide } = useStore();
  const td = s.teardown;
  const { mesh } = useDeviceMesh(td?.meshKey);
  const g = td && s.guide && s.guide.forDevice === deviceKey(td) ? s.guide : null;
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [elapsed, setElapsed] = useState(0);
  const [idx, setIdx] = useState(0);

  const load = async () => {
    if (!td) return;
    setErr(""); setLoading(true); setIdx(0);
    try { setGuide(await fetchGuide(td)); }
    catch (e) { setErr((e as Error).message); }
    finally { setLoading(false); }
  };
  useEffect(() => { if (td && !g && !loading && !err) load(); }, [td]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!loading) return;
    setElapsed(0);
    const t = setInterval(() => setElapsed((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [loading]);

  const n = g?.steps.length ?? 0;
  const done = !!g && idx >= n;

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === "ArrowRight") setIdx((i) => Math.min(n, i + 1));
      if (e.key === "ArrowLeft") setIdx((i) => Math.max(0, i - 1));
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [n]);

  const { focusIds, removedIds } = useMemo(() => {
    if (!g || done) return { focusIds: undefined, removedIds: undefined };
    return { focusIds: g.steps[idx].partIds, removedIds: g.steps.slice(0, idx).flatMap((st) => st.partIds) };
  }, [g, idx, done]);

  const freed = (ids: string[]) => ids.map((id) => td?.parts.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p);
  const status = loading ? { cls: "bg-cu-soft text-cu", t: `Writing · ${elapsed}s` }
    : err ? { cls: "bg-warn-soft text-warn", t: "Couldn't write" }
    : g && !g.safeToOpen ? { cls: "bg-warn-soft text-warn", t: "Don't open" }
    : g ? { cls: "bg-ok/15 text-ok", t: done ? "Done" : `Step ${idx + 1} of ${n}` }
    : { cls: "bg-raise text-muted", t: "Waiting" };

  if (!td) {
    return (
      <div className="page-in flex min-h-[70vh] flex-col items-center justify-center px-6 text-center lg:h-screen">
        {/* hairline: stacked sieves, one rises clear: sorting parts */}
        <div className="w-[min(240px,55vw)]"><Sieve theme="dark" play intensity={0.75} label="Sieves sorting parts" /></div>
        <h1 className="mt-8 max-w-xl text-[clamp(30px,4vw,46px)] font-semibold leading-[1.05] tracking-[-0.04em]">
          Take it apart, step by step. <span className="text-muted">Scan something first.</span>
        </h1>
        <p className="mt-4 max-w-md text-[16px] text-[#d4d4d8]">We write a safe disassembly guide for the exact device you scan.</p>
        <div className="mt-8"><Button size="lg" href="#/app/scan" arrow><Icon name="scan" />Scan a device</Button></div>
      </div>
    );
  }

  return (
    <div className="page-in grid grid-cols-[minmax(0,1fr)] lg:h-screen lg:grid-cols-[minmax(0,1fr)_420px]">
      {/* stage: the model follows the steps */}
      <section className="relative h-[70vh] min-w-0 overflow-hidden bg-[radial-gradient(ellipse_at_50%_45%,#262626,#1b1b1b_70%)] lg:h-auto">
        {g && !loading && (
          <div className="absolute inset-0">
            <PartsModel3D teardown={td} mesh={mesh} explode={done ? 0.6 : 0} selected={null} show={ALL} focusIds={focusIds} removedIds={removedIds} onPick={() => {}} />
          </div>
        )}

        {loading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-6">
            <DotOrb big />
            <div className="glass flex items-center gap-3 !rounded-full px-5 py-3 text-[14px]">
              <span className="h-4 w-4 animate-spin rounded-full border-2 border-cu border-t-transparent" />
              Gemini is writing your guide… <span className="font-mono text-muted">{elapsed}s</span>
              {elapsed > 20 && <span className="text-muted">· trying a backup model</span>}
            </div>
          </div>
        )}

        {/* current step, top left */}
        {g && !loading && (
          <div key={idx} className="glass rise absolute left-[18px] top-[18px] flex w-[320px] max-w-[calc(100%-36px)] flex-col gap-2 px-[18px] py-4">
            <p className="flex items-center gap-2 text-[13px] font-medium text-muted">
              {g.source === "sample" && <span className="rounded-full border border-dashed border-muted px-[7px] py-px text-[11px]">Sample</span>}
              <span className="truncate">{td.name}</span>
            </p>
            {done ? (
              <>
                <div className="kpi-big">{td.parts.length}<span>parts sorted</span></div>
                <div className="share-bar">{FATES.map((f) => <i key={f} style={{ width: `${(td.parts.filter((p) => p.fate === f).length / Math.max(1, td.parts.length)) * 100}%`, background: FATE[f].color }} />)}</div>
              </>
            ) : (
              <>
                <div className="kpi-big">{idx + 1}<span>of {n} · {g.steps[idx].title}</span></div>
                {freed(g.steps[idx].partIds).length > 0 && (
                  <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-muted">
                    {freed(g.steps[idx].partIds).map((p) => (
                      <li key={p.id} className="inline-flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-full" style={{ background: FATE[p.fate].color }} />{p.name}</li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </div>
        )}

        {/* step timeline, bottom centre */}
        {g && !loading && (
          <div className="glass absolute bottom-[22px] left-1/2 flex w-[min(600px,calc(100%-40px))] -translate-x-1/2 items-center gap-3 !rounded-full py-2 pl-2 pr-2">
            <button type="button" onClick={() => setIdx((i) => Math.max(0, i - 1))} disabled={idx === 0}
              className="rounded-full bg-raise px-3.5 py-2 text-[13px] font-medium disabled:opacity-40">Back</button>
            <div className="flex flex-1 items-center gap-1">
              {Array.from({ length: n + 1 }).map((_, i) => (
                <button key={i} type="button" onClick={() => setIdx(i)} aria-label={i < n ? `Step ${i + 1}` : "Done"}
                  className={`h-1.5 flex-1 rounded-full transition-colors ${i < idx ? "bg-cu" : i === idx ? "bg-text" : "bg-text/15"}`} />
              ))}
            </div>
            {done
              ? <Button size="sm" href="#/app/place" arrow>Drop it off</Button>
              : <Button size="sm" onClick={() => setIdx((i) => Math.min(n, i + 1))} arrow>{idx === n - 1 ? "Finish" : "Next"}</Button>}
          </div>
        )}

        {err && !loading && (
          <div className="glass rise absolute left-1/2 top-[18px] z-10 flex w-[min(520px,calc(100%-36px))] -translate-x-1/2 gap-3 p-4">
            <Icon name="warn" className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
            <div className="flex-1">
              <p className="text-[13.5px] leading-relaxed text-warn">{err}</p>
              <div className="mt-2"><Button size="sm" variant="secondary" onClick={load}>Try again</Button></div>
            </div>
          </div>
        )}
      </section>

      {/* deck: the guide */}
      <aside className="flex min-h-0 flex-col border-t border-line bg-shell lg:h-screen lg:border-l lg:border-t-0">
        <header className="flex items-center justify-between gap-3 px-5 py-4">
          <h2 className="text-[15px] font-semibold">Take it apart</h2>
          <span className={`pill ${status.cls}`}>{status.t}</span>
        </header>

        <div className="thin-scroll flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-4 pb-4">
          {g && (
            <div className="step">
              <div className="facts-row">
                <span>Difficulty <b>{g.difficulty}</b></span>
                <span>About <b>{g.minutes} min</b></span>
                <span><b>{n}</b> steps</span>
              </div>
              {g.tools.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[12px] font-medium text-muted">Tools</p>
                  <div className="facts-row">{g.tools.map((t) => <span key={t}>{t}</span>)}</div>
                </div>
              )}
              <div className="verdict !gap-1.5" style={tone("#facc15")}>
                <span className="flex items-center gap-1.5 text-[13px] font-semibold text-warn"><Icon name="warn" className="h-3.5 w-3.5" />Safety first</span>
                {g.safety.map((x) => <span key={x} className="text-[12.5px] leading-snug text-[#d4d4d8]">{x}</span>)}
                <span className="text-[12.5px] leading-snug text-muted">You can stop at any step: drop-offs take whole devices too.</span>
              </div>
              {!g.safeToOpen && (
                <div className="verdict !gap-1" style={tone("#facc15")}>
                  <span className="text-[14px] font-semibold text-warn">Don't open this one</span>
                  <span className="text-[12.5px] leading-snug text-[#d4d4d8]">{g.stopReason || "It has parts that are dangerous to handle at home."} Do the safe steps below, then take it whole to the Halton depot.</span>
                </div>
              )}
            </div>
          )}

          {loading && [0, 1, 2, 3, 4].map((i) => <div key={i} className="step h-16 animate-pulse" />)}

          {g && g.steps.map((st, i) => {
            const open = i === idx;
            const parts = freed(st.partIds);
            return (
              <div key={i} className={`step !gap-0 transition-opacity ${open ? "" : "!bg-transparent opacity-80 hover:opacity-100"}`}>
                <button type="button" onClick={() => setIdx(i)} className="flex items-center gap-3 text-left">
                  <span className={`step-n ${i < idx ? "!bg-cu !text-shell" : i === idx ? "" : "dim"}`}>{i < idx ? "✓" : i + 1}</span>
                  <span className={`text-[14px] ${open ? "font-semibold" : "text-[#d4d4d8]"}`}>{st.title}</span>
                </button>
                <div className="expand" data-open={open}>
                  <div>
                    <div className="flex flex-col gap-2.5 pl-[34px] pt-2.5">
                      <p className="text-[13.5px] leading-relaxed text-[#d4d4d8]">{st.instruction}</p>
                      {parts.length > 0 && (
                        <div className="facts-row">
                          {parts.map((p) => (
                            <span key={p.id} className="inline-flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-full" style={{ background: FATE[p.fate].color }} />{p.name} <b style={{ color: FATE[p.fate].color }}>{FATE[p.fate].label.toLowerCase()}</b></span>
                          ))}
                        </div>
                      )}
                      {st.tip && <div className="verdict" style={tone("#4ade80")}><span className="text-[12.5px] leading-snug text-[#d4d4d8]"><b className="text-ok">Tip · </b>{st.tip}</span></div>}
                      {st.warning && <div className="verdict" style={tone("#facc15")}><span className="text-[12.5px] leading-snug text-warn">{st.warning}</span></div>}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}

          {g && (
            <div className={`step !gap-0 ${done ? "" : "!bg-transparent opacity-80 hover:opacity-100"}`}>
              <button type="button" onClick={() => setIdx(n)} className="flex items-center gap-3 text-left">
                <span className={`step-n ${done ? "" : "dim"}`}>✓</span>
                <span className={`text-[14px] ${done ? "font-semibold" : "text-[#d4d4d8]"}`}>Sort it and drop it off</span>
              </button>
              <div className="expand" data-open={done}>
                <div>
                  <div className="flex flex-col gap-2.5 pl-[34px] pt-2.5">
                    <p className="text-[13.5px] leading-relaxed text-[#d4d4d8]">{g.finish}</p>
                    <div className="share-bar">{FATES.map((f) => <i key={f} style={{ width: `${(td.parts.filter((p) => p.fate === f).length / Math.max(1, td.parts.length)) * 100}%`, background: FATE[f].color }} />)}</div>
                    <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-muted">
                      {FATES.map((f) => <li key={f} className="inline-flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-full" style={{ background: FATE[f].color }} />{FATE[f].label} {td.parts.filter((p) => p.fate === f).length}</li>)}
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <footer className="flex items-center justify-between gap-3 border-t border-line px-5 py-3.5">
          <span className="min-w-0 truncate text-[12.5px] text-muted">{g ? (g.source === "sample" ? "Sample guide" : `Written by ${g.model ?? "Gemini"}`) : "Use ← → to move between steps."}</span>
          <Button size="sm" variant={done ? "primary" : "secondary"} href="#/app/place" arrow>Drop-off map</Button>
        </footer>
      </aside>
    </div>
  );
}
