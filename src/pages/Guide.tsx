import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { Sieve } from "@lucasmarkes/hairline/react";
import { PartsModel3D } from "../components/PartsModel3D";
import { Button, DotOrb, Icon } from "../components/ui";
import { deviceKey, fetchGuide, type Guide as GuideT } from "../guide";
import { useStore } from "../store";
import { useDeviceMesh } from "../mesh";
import { FATE, type Fate, type Teardown } from "../teardown";

/*
  Take it apart, as a workbench.
  Stage: the 3D model follows along (the step's parts lift out and glow, removed parts slide away),
  with the current step written on it and a circuit-trace rail of steps along the bottom.
  Bench (right): the job sheet, a tool checklist, the safety notes, and a parts tray that fills
  its reuse / recycle / hazardous bins as parts come out.
*/

const ALL: Record<Fate, boolean> = { reuse: true, recycle: true, hazardous: true };
const FATES: Fate[] = ["reuse", "recycle", "hazardous"];
const tone = (c: string) => ({ "--c": c }) as CSSProperties;
const pad = (n: number) => String(n).padStart(2, "0");
const LEVEL = { easy: 1, medium: 2, hard: 3 } as const;

type Part = Teardown["parts"][number];

/** lg and up: the step card sits on the stage, so the model moves over to make room */
function useWide() {
  const q = "(min-width: 1024px)";
  const [wide, setWide] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const on = () => setWide(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return wide;
}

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

  const wide = useWide();
  const n = g?.steps.length ?? 0;
  const done = !!g && idx >= n;
  const go = (i: number) => setIdx(Math.max(0, Math.min(n, i)));

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input, textarea")) return;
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

  const byId = (ids: string[]) => ids.map((id) => td?.parts.find((p) => p.id === id)).filter((p): p is Part => !!p);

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

  const status = loading ? { cls: "bg-cu-soft text-cu", t: `Writing · ${elapsed}s` }
    : err ? { cls: "bg-warn-soft text-warn", t: "Couldn't write" }
    : g && !g.safeToOpen ? { cls: "bg-warn-soft text-warn", t: "Don't open" }
    : g ? { cls: "bg-ok/15 text-ok", t: done ? "Done" : `Step ${idx + 1} of ${n}` }
    : { cls: "bg-raise text-muted", t: "Waiting" };

  const card = g && !loading && <StepCard g={g} td={td} idx={idx} done={done} byId={byId} />;

  return (
    <div className="page-in grid grid-cols-[minmax(0,1fr)] lg:h-screen lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_400px]">
      {/* stage: the model follows the steps */}
      <section className="relative h-[62vh] min-w-0 overflow-hidden bg-[radial-gradient(ellipse_at_62%_42%,#262626,#181818_72%)] lg:h-auto">
        <div className="grid-bg pointer-events-none absolute inset-0 opacity-60" />
        {g && !loading && (
          <div className="absolute inset-0">
            <PartsModel3D shiftX={wide ? 0.2 : 0} teardown={td} mesh={mesh} explode={done ? 0.6 : 0} selected={null} show={ALL} focusIds={focusIds} removedIds={removedIds} onPick={() => {}} />
          </div>
        )}

        {/* top bar */}
        <div className="absolute inset-x-[18px] top-[18px] flex items-center justify-between gap-3">
          <p className="glass flex min-w-0 items-center gap-2 !rounded-full py-1.5 pl-1.5 pr-4 text-[13px] font-medium">
            <span className={`pill ${status.cls}`}>{status.t}</span>
            {g?.source === "sample" && <span className="rounded-full border border-dashed border-muted px-[7px] py-px text-[11px] text-muted">Sample</span>}
            <span className="truncate text-muted">{td.name}</span>
          </p>
          {g && !loading && (
            <p className="hidden items-center gap-1.5 text-[12px] text-muted lg:flex">
              <kbd className="kbd">←</kbd><kbd className="kbd">→</kbd> to move
            </p>
          )}
        </div>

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

        {/* the step itself, written on the stage (wide screens) */}
        {card && <div className="absolute bottom-[96px] left-[20px] top-[72px] hidden w-[clamp(280px,40%,420px)] flex-col justify-end lg:flex">{card}</div>}

        {/* circuit-trace step rail */}
        {g && !loading && <Rail g={g} idx={idx} done={done} go={go} />}

        {err && !loading && (
          <div className="glass rise absolute left-1/2 top-[70px] z-10 flex w-[min(520px,calc(100%-36px))] -translate-x-1/2 gap-3 p-4">
            <Icon name="warn" className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
            <div className="flex-1">
              <p className="text-[13.5px] leading-relaxed text-warn">{err}</p>
              <div className="mt-2"><Button size="sm" variant="secondary" onClick={load}>Try again</Button></div>
            </div>
          </div>
        )}
      </section>

      {/* the step again, under the stage on small screens */}
      {card && <div className="border-t border-line p-4 lg:hidden">{card}</div>}

      <Bench g={g} td={td} loading={loading} idx={idx} done={done} focusIds={focusIds} removedIds={removedIds} />
    </div>
  );
}

function StepCard({ g, td, idx, done, byId }: { g: GuideT; td: Teardown; idx: number; done: boolean; byId: (ids: string[]) => Part[] }) {
  const n = g.steps.length;
  if (done) {
    const count = (f: Fate) => td.parts.filter((p) => p.fate === f).length;
    return (
      <article key="done" className="guide-card rise">
        <p className="guide-eyebrow">All {pad(n)} steps done</p>
        <h2 className="guide-title">Sort it and drop it off</h2>
        {g.finish && <p className="guide-body">{g.finish}</p>}
        <div className="share-bar mt-1">{FATES.map((f) => <i key={f} style={{ width: `${(count(f) / Math.max(1, td.parts.length)) * 100}%`, background: FATE[f].color }} />)}</div>
        <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted">
          {FATES.map((f) => <li key={f} className="inline-flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-full" style={{ background: FATE[f].color }} />{FATE[f].label} <b className="font-mono text-text">{count(f)}</b></li>)}
        </ul>
        <div className="mt-1"><Button href="#/app/place" arrow><Icon name="pin" />Find a drop-off</Button></div>
      </article>
    );
  }
  const st = g.steps[idx];
  const parts = byId(st.partIds);
  return (
    <article key={idx} className="guide-card rise">
      <p className="guide-eyebrow">Step {pad(idx + 1)} <span>/ {pad(n)}</span></p>
      <h2 className="guide-title">{st.title}</h2>
      {st.instruction && <p className="guide-body">{st.instruction}</p>}
      {parts.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <p className="text-[11.5px] font-medium uppercase tracking-[0.08em] text-muted">Comes out</p>
          <div className="facts-row">
            {parts.map((p) => (
              <span key={p.id} className="inline-flex items-center gap-1.5"><i className="inline-block h-2 w-2 rounded-full" style={{ background: FATE[p.fate].color }} />{p.name} <b style={{ color: FATE[p.fate].color }}>{FATE[p.fate].label.toLowerCase()}</b></span>
            ))}
          </div>
        </div>
      )}
      {parts.length === 0 && <p className="text-[12.5px] text-muted">Nothing comes out yet: this step gets the device ready for the next one.</p>}
      {st.warning && <div className="verdict" style={tone("#facc15")}><span className="flex gap-2 text-[13px] leading-snug text-warn"><Icon name="warn" className="mt-0.5 h-3.5 w-3.5 shrink-0" />{st.warning}</span></div>}
      {st.tip && <div className="verdict" style={tone("#4ade80")}><span className="text-[13px] leading-snug text-[#d4d4d8]"><b className="text-ok">Tip · </b>{st.tip}</span></div>}
    </article>
  );
}

/** Steps as pads on a copper trace: the trace fills as you go. */
function Rail({ g, idx, done, go }: { g: GuideT; idx: number; done: boolean; go: (i: number) => void }) {
  const n = g.steps.length;
  const fill = n ? Math.min(1, idx / n) : 0;
  return (
    <div className="glass absolute bottom-[20px] left-1/2 flex w-[min(760px,calc(100%-36px))] -translate-x-1/2 items-center gap-3 !rounded-full p-2">
      <button type="button" onClick={() => go(idx - 1)} disabled={idx === 0} aria-label="Previous step"
        className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-raise text-text transition-colors hover:bg-line disabled:opacity-35">
        <Icon name="chevron" className="h-3.5 w-3.5 rotate-180" />
      </button>
      <ol className="trace relative flex flex-1 items-center justify-between" style={{ "--fill": fill } as CSSProperties}>
        {g.steps.map((st, i) => {
          const state = i < idx ? "done" : i === idx && !done ? "now" : "next";
          return (
            <li key={i} className="relative z-[1]">
              <button type="button" onClick={() => go(i)} title={st.title} aria-label={`Step ${i + 1}: ${st.title}`} aria-current={state === "now" ? "step" : undefined}
                className="pad" data-state={state}>
                {state === "done" ? <Icon name="check" className="h-3 w-3" /> : i + 1}
              </button>
            </li>
          );
        })}
        <li className="relative z-[1]">
          <button type="button" onClick={() => go(n)} title="Sort it and drop it off" aria-label="Finish" className="pad" data-state={done ? "now" : "next"}>
            <Icon name="pin" className="h-3 w-3" />
          </button>
        </li>
      </ol>
      {done
        ? <Button size="sm" href="#/app/place" arrow>Drop it off</Button>
        : <Button size="sm" onClick={() => go(idx + 1)} arrow>{idx === n - 1 ? "Finish" : "Next"}</Button>}
    </div>
  );
}

function Bench({ g, td, loading, idx, done, focusIds, removedIds }: {
  g: GuideT | null; td: Teardown; loading: boolean; idx: number; done: boolean;
  focusIds?: string[]; removedIds?: string[];
}) {
  const [have, setHave] = useState<Record<string, boolean>>({});
  useEffect(() => setHave({}), [g]);
  const ready = g ? g.tools.filter((t) => have[t]).length : 0;
  const out = new Set(done ? td.parts.map((p) => p.id) : [...(removedIds ?? []), ...(focusIds ?? [])]);
  const now = new Set(focusIds ?? []);

  return (
    <aside className="flex min-h-0 flex-col border-t border-line bg-shell lg:h-screen lg:border-l lg:border-t-0">
      <header className="flex items-baseline justify-between gap-3 px-5 pb-3 pt-5">
        <h2 className="text-[17px] font-semibold tracking-[-0.02em]">Take it apart</h2>
        <span className="font-mono text-[12px] text-muted">{g ? `${pad(done ? g.steps.length : idx)}/${pad(g.steps.length)} done` : ""}</span>
      </header>

      <div className="thin-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-4">
        {loading && [0, 1, 2, 3].map((i) => <div key={i} className="bench-card h-24 animate-pulse" />)}

        {g && !g.safeToOpen && (
          <div className="verdict !gap-1 !bg-warn-soft" style={tone("#facc15")}>
            <span className="flex items-center gap-1.5 text-[14px] font-semibold text-warn"><Icon name="warn" className="h-4 w-4" />Don't open this one</span>
            <span className="text-[13px] leading-snug text-[#d4d4d8]">{g.stopReason || "It has parts that are dangerous to handle at home."} Do the safe steps, then take it whole to the Halton depot.</span>
          </div>
        )}

        {g && (
          <section className="grid grid-cols-3 divide-x divide-line rounded-2xl bg-raise">
            <div className="flex flex-col gap-2 p-3.5">
              <span className="bench-label">Difficulty</span>
              <span className="flex items-end gap-[3px]" aria-label={g.difficulty}>
                {[1, 2, 3].map((l) => <i key={l} className="w-[7px] rounded-sm" style={{ height: 6 + l * 4, background: l <= LEVEL[g.difficulty] ? "var(--color-cu)" : "var(--color-line)" }} />)}
              </span>
              <b className="text-[14px] font-semibold capitalize">{g.difficulty}</b>
            </div>
            <div className="flex flex-col gap-2 p-3.5">
              <span className="bench-label">Time</span>
              <b className="mt-auto font-mono text-[22px] font-medium leading-none">{g.minutes}<span className="ml-1 font-sans text-[12px] text-muted">min</span></b>
            </div>
            <div className="flex flex-col gap-2 p-3.5">
              <span className="bench-label">Steps</span>
              <b className="mt-auto font-mono text-[22px] font-medium leading-none">{g.steps.length}</b>
            </div>
          </section>
        )}

        {g && g.tools.length > 0 && (
          <section className="bench-card">
            <div className="flex items-center justify-between">
              <span className="bench-label flex items-center gap-1.5"><Icon name="tools" className="h-3.5 w-3.5" />Tools</span>
              <span className={`font-mono text-[12px] ${ready === g.tools.length ? "text-ok" : "text-muted"}`}>{ready}/{g.tools.length} ready</span>
            </div>
            <ul className="flex flex-col">
              {g.tools.map((t) => (
                <li key={t}>
                  <label className="tool-row">
                    <input type="checkbox" checked={!!have[t]} onChange={(e) => setHave((h) => ({ ...h, [t]: e.target.checked }))} />
                    <span className="tool-box"><Icon name="check" className="h-3 w-3" /></span>
                    <span className="tool-name">{t}</span>
                  </label>
                </li>
              ))}
            </ul>
          </section>
        )}

        {g && g.safety.length > 0 && (
          <section className="bench-card !gap-2" style={{ boxShadow: "inset 3px 0 0 var(--color-warn)" }}>
            <span className="bench-label flex items-center gap-1.5 !text-warn"><Icon name="warn" className="h-3.5 w-3.5" />Safety first</span>
            <ul className="flex flex-col gap-1.5">
              {g.safety.map((x) => <li key={x} className="text-[13px] leading-snug text-[#d4d4d8]">{x}</li>)}
            </ul>
            <p className="text-[12.5px] leading-snug text-muted">You can stop at any step: drop-offs take whole devices too.</p>
          </section>
        )}

        {g && (
          <section className="bench-card">
            <div className="flex items-center justify-between">
              <span className="bench-label">Parts tray</span>
              <span className="font-mono text-[12px] text-muted">{out.size}/{td.parts.length} out</span>
            </div>
            <div className="flex flex-col gap-2">
              {FATES.map((f) => {
                const all = td.parts.filter((p) => p.fate === f);
                if (!all.length) return null;
                const freed = all.filter((p) => out.has(p.id));
                return (
                  <div key={f} className="bin" style={tone(FATE[f].color)}>
                    <div className="flex items-center justify-between text-[12.5px]">
                      <span className="flex items-center gap-1.5 font-medium"><i className="inline-block h-2 w-2 rounded-full" style={{ background: FATE[f].color }} />{FATE[f].label}</span>
                      <span className="font-mono text-muted">{freed.length}/{all.length}</span>
                    </div>
                    <div className="flex min-h-[26px] flex-wrap gap-1.5">
                      {freed.map((p) => <span key={p.id} className="bin-chip rise" data-now={now.has(p.id)}>{p.name}</span>)}
                      {freed.length < all.length && <span className="bin-chip !border-dashed !bg-transparent text-muted">{all.length - freed.length} still inside</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

      </div>

      <footer className="flex items-center justify-between gap-3 border-t border-line px-5 py-3.5">
        <span className="min-w-0 truncate text-[12.5px] text-muted">{g ? (g.source === "sample" ? "Sample guide" : `Written by ${g.model ?? "Gemini"}`) : "Use ← → to move between steps."}</span>
        <Button size="sm" variant={done ? "primary" : "secondary"} href="#/app/place" arrow>Drop-off map</Button>
      </footer>
    </aside>
  );
}
