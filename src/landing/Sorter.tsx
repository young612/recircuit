import { useEffect, useRef } from "react";
import { FATE, SAMPLE_TEARDOWNS, type Fate } from "../teardown";
import { clamp, drive, easeInOut, range } from "../lib/scroll";

/*
  The sorting run. Pinned for 320svh: the sample phone's parts sit in their sockets on a board, then
  one by one each lifts out (its socket stays behind as a dashed outline) and arcs down into the bin
  for its fate, which counts it in. Positions are measured from real placeholder elements every frame,
  so the same code works for any layout the breakpoints produce.
  0.00–0.08 arrive · 0.08–0.88 parts fly, staggered · 0.88–1 hold
*/
const PARTS = SAMPLE_TEARDOWNS.phone.parts;
const FATES: Fate[] = ["reuse", "recycle", "hazardous"];
const COPY: Record<Fate, string> = {
  reuse: "Still works as-is. Screens, cameras, speakers and switches go into new builds.",
  recycle: "No practical reuse, but full of copper, gold and aluminium. A certified drop-off recovers them.",
  hazardous: "Never the garbage. Lithium batteries go to the Halton depot.",
};
const START = 0.08, END = 0.88, SPAN = 0.2;
const at = (i: number) => START + (i * (END - START - SPAN)) / Math.max(1, PARTS.length - 1);

export function Sorter() {
  const section = useRef<HTMLElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const sockets = useRef<(HTMLElement | null)[]>([]);
  const slots = useRef<(HTMLElement | null)[]>([]);
  const chips = useRef<(HTMLElement | null)[]>([]);
  const counts = useRef<Record<string, HTMLElement | null>>({});
  const bins = useRef<Record<string, HTMLElement | null>>({});
  const bar = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const render = (p: number) => {
      const c = stage.current!.getBoundingClientRect();
      const landed: Record<string, number> = { reuse: 0, recycle: 0, hazardous: 0 };
      const hot: Record<string, boolean> = {};
      PARTS.forEach((part, i) => {
        const chip = chips.current[i], a = sockets.current[i]?.getBoundingClientRect(), b = slots.current[i]?.getBoundingClientRect();
        if (!chip || !a || !b) return;
        const t = easeInOut(range(p, at(i), at(i) + SPAN));
        const lift = Math.sin(t * Math.PI);
        const x = a.left + (b.left - a.left) * t - c.left;
        const y = a.top + (b.top - a.top) * t - c.top - lift * Math.min(90, c.height * 0.12);
        chip.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${(lift * (i % 2 ? 4 : -4)).toFixed(2)}deg) scale(${(1 + lift * 0.08).toFixed(3)})`;
        chip.style.width = `${(a.width + (b.width - a.width) * t).toFixed(1)}px`;
        chip.style.setProperty("--k", t.toFixed(3));
        chip.dataset.lifted = String(t > 0.02);
        if (t > 0.97) landed[part.fate]++;
        if (t > 0.02 && t < 0.97) hot[part.fate] = true;
      });
      for (const f of FATES) {
        if (counts.current[f]) counts.current[f]!.textContent = String(landed[f]);
        bins.current[f]?.toggleAttribute("data-hot", !!hot[f]);
      }
      if (bar.current) bar.current.style.transform = `scaleX(${clamp(range(p, START, END)).toFixed(4)})`;
    };
    const stop = drive(section.current!, render);
    const onResize = () => render(Math.min(1, Math.max(0, -section.current!.getBoundingClientRect().top / Math.max(1, section.current!.offsetHeight - innerHeight))));
    window.addEventListener("resize", onResize);
    return () => { stop(); window.removeEventListener("resize", onResize); };
  }, []);

  const totals = Object.fromEntries(FATES.map((f) => [f, PARTS.filter((p) => p.fate === f).length]));

  return (
    <section id="sort" ref={section} className="relative h-[320svh]" aria-labelledby="sort-title">
      <div className="sticky top-0 flex h-[100svh] flex-col overflow-hidden">
        <div ref={stage} className="relative mx-auto flex h-full w-full max-w-[1180px] flex-col justify-center gap-[clamp(10px,2.4vh,28px)] px-5 pt-[60px] md:px-6 md:pt-16">
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
            <div>
              <span className="eyebrow">The sort</span>
              <h2 id="sort-title" className="mt-3 max-w-[24ch] text-[clamp(25px,4.2vw,48px)] font-semibold leading-[1.06] tracking-[-0.035em]">
                Every part gets a colour. <span className="text-muted">Each one says what's next.</span>
              </h2>
            </div>
            <div className="hud hidden text-right sm:block">
              <div>Sample teardown</div>
              <div className="mt-1 text-text/80">{SAMPLE_TEARDOWNS.phone.name} · {PARTS.length} parts</div>
            </div>
          </div>

          {/* the board the parts come out of */}
          <div className="sort-board">
            <div className="hud mb-3 hidden items-center justify-between sm:flex"><span>Inside one old phone</span><span className="hidden sm:inline">Scroll to sort</span></div>
            <div className="flex flex-wrap gap-1.5 md:gap-2">
              {PARTS.map((p, i) => (
                <span key={p.id} ref={(el) => { sockets.current[i] = el; }} className="sort-chip sort-socket" aria-hidden>
                  <i />{p.name}
                </span>
              ))}
            </div>
            <div className="absolute inset-x-0 bottom-0 h-[2px] overflow-hidden rounded-b-[22px]">
              <div ref={bar} className="h-full origin-left bg-cu shadow-[0_0_12px_#f0743e]" style={{ transform: "scaleX(0)" }} />
            </div>
          </div>

          {/* the bins */}
          <div className="grid gap-2 md:grid-cols-3 md:gap-3">
            {FATES.map((f) => (
              <div key={f} ref={(el) => { bins.current[f] = el; }} className="sort-bin" style={{ "--c": FATE[f].color } as React.CSSProperties}>
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: FATE[f].color, boxShadow: `0 0 14px ${FATE[f].color}` }} />
                      <span className="text-[18px] font-semibold tracking-[-0.02em] md:text-[26px]" style={{ color: FATE[f].color }}>{FATE[f].label}</span>
                    </div>
                    <p className="mt-2 hidden max-w-[34ch] text-[14px] leading-relaxed text-muted md:block">{COPY[f]}</p>
                  </div>
                  <div className="font-mono text-[13px] text-muted tabular-nums"><span ref={(el) => { counts.current[f] = el; }} className="text-[18px] text-text md:text-[28px]">0</span> / {totals[f]}</div>
                </div>
                <div className="mt-2 flex min-h-[26px] flex-wrap gap-1.5 md:mt-4 md:min-h-[34px] md:gap-2">
                  {PARTS.map((p, i) => p.fate !== f ? null : (
                    <span key={p.id} ref={(el) => { slots.current[i] = el; }} className="sort-chip sort-slot" aria-hidden><i />{p.name}</span>
                  ))}
                </div>
              </div>
            ))}
          </div>

          {/* the parts themselves, flying between the two */}
          <div className="pointer-events-none absolute inset-0" aria-hidden>
            {PARTS.map((p, i) => (
              <span key={p.id} ref={(el) => { chips.current[i] = el; }} className="sort-chip sort-flyer" style={{ "--c": FATE[p.fate].color } as React.CSSProperties}>
                <i />{p.name}
              </span>
            ))}
          </div>
          <ul className="sr-only">
            {PARTS.map((p) => <li key={p.id}>{p.name}: {FATE[p.fate].label}</li>)}
          </ul>
        </div>
      </div>
    </section>
  );
}
