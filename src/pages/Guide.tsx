import { useEffect, useMemo, useState } from "react";
import { PartsModel3D } from "../components/PartsModel3D";
import { Button, Dots, PageHead } from "../components/ui";
import { deviceKey, fetchGuide } from "../guide";
import { useStore } from "../store";
import { FATE, type Fate } from "../teardown";

/*
  Take it apart, step by step: a disassembly guide for the scanned device. The 3D model follows along:
  the parts that come free in the current step lift out and glow, parts already removed slide away.
*/

const ALL: Record<Fate, boolean> = { reuse: true, recycle: true, hazardous: true };
const DIFF: Record<string, number> = { easy: 1, medium: 2, hard: 3 };

export function Guide() {
  const { s, setGuide } = useStore();
  const td = s.teardown;
  const fresh = td && s.guide && s.guide.forDevice === deviceKey(td) ? s.guide : null;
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

  useEffect(() => { if (td && !fresh && !loading && !err) load(); }, [td]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!loading) return;
    setElapsed(0);
    const t = setInterval(() => setElapsed((x) => x + 1), 1000);
    return () => clearInterval(t);
  }, [loading]);

  const g = fresh;
  const n = g?.steps.length ?? 0;
  const done = idx >= n;

  // keyboard: ← → to move through steps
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

  const partById = (id: string) => td?.parts.find((p) => p.id === id);
  const freed = (ids: string[]) => ids.map(partById).filter((p): p is NonNullable<typeof p> => !!p);

  if (!td) {
    return (
      <div className="page-in">
        <PageHead title="Take it apart, step by step." sub="Scan a device first, and we'll write a safe disassembly guide for that exact device." />
        <div className="mt-8"><Button href="#/app/scan" arrow>Scan a device</Button></div>
      </div>
    );
  }

  return (
    <div className="page-in">
      <PageHead
        title="Take it apart, step by step."
        sub="Only take apart what you want to reuse. Every drop-off also accepts whole devices, so it's always fine to stop early."
        aside={<Button variant="secondary" href="#/app/scan">Back to the scan</Button>}
      />

      {/* summary */}
      <section className="mt-8 grid overflow-hidden rounded-xl border border-text/10 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="p-5">
          <div className="font-mono text-[12px] text-text/40">{g ? (g.source === "sample" ? "sample guide" : `written by ${g.model ?? "Gemini"}`) : "guide for"}</div>
          <div className="mt-1 font-display text-[28px] leading-tight">{td.name}</div>
          {g && (
            <div className="mt-2 flex items-center gap-4 text-[13px] text-text/60">
              <span className="flex items-center gap-2">Difficulty <Dots n={DIFF[g.difficulty] ?? 2} /></span>
              <span>About {g.minutes} min</span>
              <span>{n} steps</span>
            </div>
          )}
        </div>
        <div className="border-t border-text/[0.07] p-5 md:border-l md:border-t-0">
          <div className="text-[12px] text-text/45">Tools</div>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {(g?.tools ?? []).map((t) => <span key={t} className="rounded-md bg-text/[0.06] px-2 py-1 text-[12px] text-text/80">{t}</span>)}
            {!g && <span className="text-[13px] text-text/35">…</span>}
          </div>
        </div>
        <div className="border-t border-text/[0.07] bg-warn/[0.04] p-5 md:border-l md:border-t-0">
          <div className="text-[12px] text-warn/80">Safety first</div>
          <ul className="mt-2 space-y-1 text-[13px] leading-snug text-text/75">
            {(g?.safety ?? []).map((x) => <li key={x} className="flex gap-2"><span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-warn" />{x}</li>)}
            {!g && <li className="text-text/35">…</li>}
          </ul>
        </div>
      </section>

      {g && !g.safeToOpen && (
        <section className="mt-4 rounded-xl border border-warn/40 bg-warn/[0.07] p-5">
          <div className="font-display text-[26px] text-warn">Don't open this one.</div>
          <p className="mt-1 max-w-3xl text-[14px] leading-relaxed text-text/75">{g.stopReason || "It has parts that are dangerous to handle at home."} Follow the safe steps below, then take it whole to the Halton depot.</p>
          <div className="mt-3"><Button size="sm" href="#/app/place" arrow>Find the depot</Button></div>
        </section>
      )}

      {loading && (
        <section className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <div className="flex min-h-[460px] items-center justify-center rounded-xl border border-text/10 bg-well">
            <span className="rounded-full border border-text/10 bg-shell/85 px-4 py-2 font-mono text-[12px] text-text/70">Writing your guide… {elapsed}s{elapsed > 20 ? " · Gemini is busy, trying a backup model" : ""}</span>
          </div>
          <div className="space-y-3 rounded-xl border border-text/10 p-5">
            {[0, 1, 2, 3, 4, 5].map((i) => <div key={i} className="h-12 animate-pulse rounded-lg bg-text/[0.05]" />)}
          </div>
        </section>
      )}

      {err && !loading && (
        <section className="mt-4 rounded-xl border border-warn/30 bg-shell p-5">
          <p className="text-[14px] text-warn">{err}</p>
          <div className="mt-3"><Button size="sm" variant="secondary" onClick={load}>Try again</Button></div>
        </section>
      )}

      {g && !loading && (
        <section className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          {/* 3D follows the steps */}
          <div className="relative flex min-h-[560px] flex-col overflow-hidden rounded-xl border border-text/10 bg-well">
            <div className="relative flex-1">
              <div className="absolute inset-0">
                <PartsModel3D teardown={td} explode={done ? 0.6 : 0} selected={null} show={ALL} focusIds={focusIds} removedIds={removedIds} onPick={() => {}} />
              </div>
              <div key={idx} className="rise pointer-events-none absolute left-4 top-4 rounded-lg border border-text/10 bg-shell/85 px-3 py-2 backdrop-blur">
                <div className="font-mono text-[11px] text-cu">{done ? "done" : `step ${idx + 1} of ${n}`}</div>
                <div className="text-[14px] font-medium">{done ? "Everything sorted" : g.steps[idx].title}</div>
              </div>
            </div>
            <div className="flex items-center gap-3 border-t border-text/[0.07] px-4 py-3">
              <Button size="sm" variant="secondary" onClick={() => setIdx((i) => Math.max(0, i - 1))} disabled={idx === 0}>Back</Button>
              <div className="flex flex-1 items-center gap-1">
                {Array.from({ length: n + 1 }).map((_, i) => (
                  <button key={i} type="button" onClick={() => setIdx(i)} aria-label={i < n ? `Step ${i + 1}` : "Done"}
                    className={`h-1.5 flex-1 rounded-full transition-colors ${i < idx ? "bg-cu" : i === idx ? "bg-ink" : "bg-text/15"}`} />
                ))}
              </div>
              {done
                ? <Button size="sm" href="#/app/place" arrow>Drop it off</Button>
                : <Button size="sm" onClick={() => setIdx((i) => Math.min(n, i + 1))} arrow>{idx === n - 1 ? "Finish" : "Next step"}</Button>}
            </div>
          </div>

          {/* the steps */}
          <ol className="flex max-h-[640px] flex-col overflow-y-auto rounded-xl border border-text/10 bg-raise/40">
            {g.steps.map((st, i) => {
              const open = i === idx;
              const parts = freed(st.partIds);
              return (
                <li key={i} className="border-b border-text/[0.06]">
                  <button type="button" onClick={() => setIdx(i)} className={`flex w-full items-start gap-3 px-5 py-3 text-left transition-colors ${open ? "bg-text/[0.05]" : "hover:bg-text/[0.03]"}`}>
                    <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] ${i < idx ? "bg-cu text-shell" : open ? "bg-ink text-shell" : "bg-text/10 text-text/60"}`}>{i < idx ? "✓" : i + 1}</span>
                    <span className={`text-[14px] ${open ? "font-medium text-text" : "text-text/75"}`}>{st.title}</span>
                  </button>
                  <div className="expand" data-open={open}>
                    <div>
                      <div className="space-y-2.5 px-5 pb-4 pl-14 text-[14px] leading-relaxed">
                        <p className="text-text/80">{st.instruction}</p>
                        {parts.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
                            <span className="text-text/40">Comes free:</span>
                            {parts.map((p) => (
                              <span key={p.id} className="inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 ring-1 ring-text/10">
                                <span className="h-1.5 w-1.5 rounded-full" style={{ background: FATE[p.fate].color }} />
                                {p.name} <span className="text-text/40">· {FATE[p.fate].label.toLowerCase()}</span>
                              </span>
                            ))}
                          </div>
                        )}
                        {st.tip && <p className="text-[13px] text-ok/90"><span className="text-text/40">Tip · </span>{st.tip}</p>}
                        {st.warning && <p className="rounded-md border border-warn/25 bg-warn/[0.06] px-3 py-2 text-[13px] text-warn/95">{st.warning}</p>}
                      </div>
                    </div>
                  </div>
                </li>
              );
            })}
            <li>
              <button type="button" onClick={() => setIdx(n)} className={`flex w-full items-start gap-3 px-5 py-3 text-left ${done ? "bg-text/[0.05]" : "hover:bg-text/[0.03]"}`}>
                <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-[11px] ${done ? "bg-ink text-shell" : "bg-text/10 text-text/60"}`}>✓</span>
                <span className={`text-[14px] ${done ? "font-medium" : "text-text/75"}`}>Sort it and drop it off</span>
              </button>
              <div className="expand" data-open={done}>
                <div>
                  <div className="space-y-3 px-5 pb-5 pl-14">
                    <p className="text-[14px] leading-relaxed text-text/80">{g.finish}</p>
                    <div className="grid grid-cols-3 gap-px overflow-hidden rounded-lg border border-text/10 bg-text/10">
                      {(["reuse", "recycle", "hazardous"] as Fate[]).map((f) => (
                        <div key={f} className="bg-shell/80 px-3 py-2">
                          <div className="font-display text-[24px] leading-none" style={{ color: FATE[f].color }}>{td.parts.filter((p) => p.fate === f).length}</div>
                          <div className="mt-1 text-[11px] text-text/55">{FATE[f].label}</div>
                        </div>
                      ))}
                    </div>
                    <Button size="sm" href="#/app/place" arrow>Find drop-offs</Button>
                  </div>
                </div>
              </div>
            </li>
          </ol>
        </section>
      )}
    </div>
  );
}
