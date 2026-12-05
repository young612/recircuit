import { useEffect, useRef, useState } from "react";
import { DROPOFFS, type Dropoff } from "../data";
import { FATE, type Fate } from "../teardown";
import { clamp, drive, easeOutCubic, range } from "../lib/scroll";

const PILES: Record<Fate, string> = { reuse: "Reuse", recycle: "Recycle", hazardous: "Depot" };
const DOWNTOWN: [number, number] = [43.4467, -79.6668]; // Lakeshore Rd E at Navy St
const km = (d: Dropoff) => {
  const R = 6371, rad = Math.PI / 180;
  const dLat = (d.lat - DOWNTOWN[0]) * rad, dLng = (d.lng - DOWNTOWN[1]) * rad;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(DOWNTOWN[0] * rad) * Math.cos(d.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
};
const site = (id: string) => DROPOFFS.find((d) => d.id === id)!;

const ROUTE = {
  eyebrow: "Where it goes",
  title: { before: "Three piles,", accent: "three addresses." },
  readoutLabel: "From downtown Oakville, straight line",
  legs: ([
    { fate: "reuse", parts: "Display, camera, speaker", site: site("salvation-army"), short: "Donate", label: "Salvation Army",
      body: "Working devices go here whole. Already took it apart? Keep the green parts for your own build." },
    { fate: "recycle", parts: "Logic board, frame, back", site: site("staples-oakville"), short: "Staples", label: "Staples Oakville",
      body: "An authorized Recycle My Electronics drop-off. The copper, gold and aluminium get recovered." },
    { fate: "hazardous", parts: "Lithium-ion battery", site: site("halton-wms"), short: "Depot", label: "Halton depot",
      body: "Household batteries and hazardous waste go to the Region's site. Wipe your data before you drop anything off." },
  ] as const).map((l) => ({ ...l, km: km(l.site) })),
};

/*
  The piles leave the board. Pinned for 400svh, three copper traces draw themselves one after
  another, each from its pile to a real drop-off, with a via riding the live end and the distance
  counting up beside it.
  0.00–0.06  arrive · 0.06–0.34 reuse leg · 0.34–0.62 recycle leg · 0.62–0.90 depot leg · 0.90–1 hold
*/
const WINDOW = [0.06, 0.9] as const;

const GEO = {
  desk: {
    view: "0 0 1200 600",
    from: [[130, 120], [130, 300], [130, 480]],
    to: [[850, 120], [850, 300], [850, 480]],
    legs: [
      "M130 120H300L360 180H520L580 120H850",
      "M130 300H260L320 240H440L500 300H600L660 360H740L800 300H850",
      "M130 480H230L290 540H560L620 480H680L740 420H760L820 480H850",
    ],
  },
  mob: {
    view: "0 0 400 500",
    from: [[40, 90], [40, 250], [40, 410]],
    to: [[340, 90], [340, 250], [340, 410]],
    legs: [
      "M40 90H110L150 130H230L270 90H340",
      "M40 250H90L130 290H170L210 250H240L280 210H300L340 250",
      "M40 410H80L120 450H210L250 410H260L300 370L340 410",
    ],
  },
};

type Variant = keyof typeof GEO;

function Board({ v, refs }: { v: Variant; refs: { legs: (SVGPathElement | null)[]; dests: (SVGGElement | null)[]; rider: { current: SVGGElement | null } } }) {
  const g = GEO[v];
  const desk = v === "desk";
  return (
    <svg viewBox={g.view} className={`h-full w-full ${desk ? "hidden md:block" : "md:hidden"}`} preserveAspectRatio="xMidYMid meet" role="img"
      aria-label="Three traces, one per pile, drawn to the drop-off that takes it.">
      <g fill="none" stroke="rgb(237 237 238 / .09)" strokeWidth="1.5" strokeDasharray="3 6">
        {g.legs.map((d) => <path key={d} d={d} />)}
      </g>
      <g fill="none" strokeWidth={desk ? 3 : 2.5} strokeLinecap="round" strokeLinejoin="round">
        {g.legs.map((d, i) => (
          <path key={d} ref={(el) => { refs.legs[i] = el; }} d={d} pathLength={1} strokeDasharray="1 1" strokeDashoffset={1}
            stroke={FATE[ROUTE.legs[i].fate].color} style={{ filter: `drop-shadow(0 0 6px ${FATE[ROUTE.legs[i].fate].color})` }} />
        ))}
      </g>
      {g.from.map(([x, y], i) => {
        const c = FATE[ROUTE.legs[i].fate].color;
        return (
          <g key={`f${i}`}>
            <circle cx={x} cy={y} r={desk ? 11 : 9} fill="#171717" stroke={c} strokeWidth="2" />
            <circle cx={x} cy={y} r={desk ? 4 : 3.5} fill={c} />
            <text x={x} y={y - (desk ? 24 : 20)} textAnchor={desk ? "middle" : "start"} dx={desk ? 0 : -12} className="rt-mono" fill={c}>
              {PILES[ROUTE.legs[i].fate]}
            </text>
          </g>
        );
      })}
      {g.to.map(([x, y], i) => {
        const leg = ROUTE.legs[i];
        const c = FATE[leg.fate].color;
        return (
          <g key={`t${i}`} ref={(el) => { refs.dests[i] = el; }} style={{ opacity: 0.3 }}>
            <rect x={x - 9} y={y - 9} width="18" height="18" rx="3" fill="#171717" stroke={c} strokeWidth="2" />
            <rect className="rt-fill" x={x - 4} y={y - 4} width="8" height="8" rx="1" fill={c} />
            {desk ? (
              <>
                <text x={x + 30} y={y - 8} className="rt-name" fill="#ececec">{leg.label}</text>
                <text x={x + 30} y={y + 14} className="rt-mono" fill="rgb(236 236 236 / .5)">{leg.site.address.split(",")[0]}</text>
                <text x={x + 30} y={y + 34} className="rt-mono" fill={c}>{leg.km.toFixed(1)} km · {leg.site.town}</text>
              </>
            ) : (
              <text x={x + 16} y={y + 34} textAnchor="end" className="rt-mono" fill="#ececec">{leg.short}</text>
            )}
          </g>
        );
      })}
      <g ref={(el) => { refs.rider.current = el; }}>
        <circle r={desk ? 14 : 11} fill="currentColor" opacity=".22" />
        <circle r={desk ? 5 : 4} fill="#ececec" />
      </g>
    </svg>
  );
}

export function Route() {
  const section = useRef<HTMLElement>(null);
  const kmOut = useRef<HTMLSpanElement>(null);
  const refs = {
    desk: { legs: [] as (SVGPathElement | null)[], dests: [] as (SVGGElement | null)[], rider: { current: null as SVGGElement | null } },
    mob: { legs: [] as (SVGPathElement | null)[], dests: [] as (SVGGElement | null)[], rider: { current: null as SVGGElement | null } },
  };
  const r = useRef(refs).current;
  const [active, setActive] = useState(0);

  useEffect(() => {
    let current = -1;
    const render = (p: number) => {
      const set = window.innerWidth >= 768 ? r.desk : r.mob;
      const n = ROUTE.legs.length;
      const u = range(p, ...WINDOW) * n;
      const act = clamp(Math.floor(u), 0, n - 1);
      set.legs.forEach((path, i) => {
        if (!path) return;
        const k = easeOutCubic(clamp(u - i));
        path.style.strokeDashoffset = String(1 - k);
        set.dests[i]!.style.opacity = String(0.3 + 0.7 * clamp(u - i - 0.85, 0, 0.15) / 0.15);
        set.dests[i]!.classList.toggle("is-on", k > 0.98);
        if (i === act) {
          const pt = path.getPointAtLength(path.getTotalLength() * k);
          const rider = set.rider.current!;
          rider.setAttribute("transform", `translate(${pt.x} ${pt.y})`);
          rider.style.color = FATE[ROUTE.legs[i].fate].color;
          kmOut.current!.textContent = (k * ROUTE.legs[i].km).toFixed(1);
        }
      });
      if (act !== current) { current = act; setActive(act); }
    };
    render(0);
    return drive(section.current!, (p) => render(p));
  }, [r]);

  const leg = ROUTE.legs[active];
  const c = FATE[leg.fate].color;

  return (
    <section id="route" ref={section} className="relative h-[400svh]" aria-labelledby="route-title">
      <div className="sticky top-0 flex h-[100svh] flex-col overflow-hidden">
        <div className="grid-bg pointer-events-none absolute inset-0 opacity-60" aria-hidden />
        <div className="relative mx-auto flex w-full max-w-[1280px] flex-wrap items-end justify-between gap-4 px-6 pt-20 md:pt-24">
          <div>
            <span className="eyebrow">{ROUTE.eyebrow}</span>
            <h2 id="route-title" className="mt-3 text-[clamp(28px,4.2vw,48px)] font-semibold leading-[1.06] tracking-[-0.035em]">
              {ROUTE.title.before} <span className="text-muted">{ROUTE.title.accent}</span>
            </h2>
          </div>
          <div className="hud text-right" aria-hidden>
            <div>{ROUTE.readoutLabel}</div>
            <div className="mt-1 text-[clamp(28px,3vw,40px)] leading-none tracking-[-0.02em] text-text" style={{ color: c }}>
              <span ref={kmOut}>0.0</span> <span className="text-[0.45em] tracking-[0.14em] text-text/50">KM</span>
            </div>
          </div>
        </div>

        <div className="relative mx-auto min-h-0 w-full max-w-[1280px] flex-1 px-6 py-4">
          <Board v="desk" refs={r.desk} />
          <Board v="mob" refs={r.mob} />
        </div>

        <div className="relative mx-auto w-full max-w-[1280px] px-6 pb-8 md:pb-10">
          <div className="flex flex-col gap-3 md:flex-row md:items-start md:gap-6">
            <div className="flex gap-1.5 pt-2" aria-hidden>
              {ROUTE.legs.map((l, i) => <span key={l.fate} className="h-[3px] w-8 rounded-full transition-colors duration-300" style={{ background: i <= active ? FATE[l.fate].color : "rgb(237 237 238 / .15)" }} />)}
            </div>
            <div key={active} className="rt-card max-w-[620px]" aria-live="polite">
              <div className="eyebrow" style={{ color: c }}>{PILES[leg.fate]} · {leg.parts}</div>
              <div className="mt-2 text-[17px] font-medium tracking-[-0.01em] md:text-[19px]">{leg.site.name}</div>
              <p className="mt-1.5 text-[14px] leading-[1.6] text-text/60">{leg.body}</p>
              <div className="mt-2 font-mono text-[11px] leading-[1.6] tracking-[0.04em] text-text/40">
                {leg.site.address} · <span className="hidden sm:inline">{leg.site.hours} · </span>
                <a href={leg.site.source} target="_blank" rel="noreferrer" className="underline decoration-text/20 underline-offset-2 hover:text-text">{leg.site.sourceName}</a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
