import { useEffect, useRef, useState, type CSSProperties, type PointerEvent as RPointerEvent, type ReactNode } from "react";
import { CircuitBg } from "../components/CircuitBg";
import { DropoffMap } from "../components/DropoffMap";
import { HeroScene, type HeroDevice } from "../components/HeroScene";
import { Button, DotOrb, Logo, Segmented } from "../components/ui";

const prefersReduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** True from the first time the element scrolls into view. */
function useInView<T extends Element>(threshold = 0.15) {
  const [el, setEl] = useState<T | null>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && (setShown(true), io.disconnect()), { threshold });
    io.observe(el);
    return () => io.disconnect();
  }, [el, threshold]);
  return [setEl, shown] as const;
}

function Reveal({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  const [ref, shown] = useInView<HTMLDivElement>();
  return (
    <div ref={ref} className={`transition-all duration-1000 ease-[cubic-bezier(.2,.7,.2,1)] ${shown ? "translate-y-0 scale-100 opacity-100" : "translate-y-10 scale-[.97] opacity-0 blur-[6px]"} ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
  );
}

/** Section heading whose words rise in one by one when it scrolls into view; muted parts are the second clause. */
function RiseHead({ parts, className = "" }: { parts: { t: string; muted?: boolean }[]; className?: string }) {
  const [ref, shown] = useInView<HTMLHeadingElement>(0.4);
  let k = 0;
  return (
    <h2 ref={ref} className={className}>
      {parts.map((part, pi) => (
        <span key={pi} className={part.muted ? "text-muted" : undefined}>
          {part.t.split(" ").map((w, wi) => (
            <span key={wi}>
              <span className="inline-block overflow-hidden pb-[0.1em] align-bottom">
                <span className={`inline-block ${shown ? "word-in" : "opacity-0"}`} style={{ animationDelay: `${k++ * 60}ms` }}>{w}</span>
              </span>{" "}
            </span>
          ))}
        </span>
      ))}
    </h2>
  );
}

/** Headline whose words rise in one by one. */
function SplitHead({ lines }: { lines: ReactNode[][] }) {
  let k = 0;
  return (
    <h1 className="text-[44px] font-semibold leading-[1.02] tracking-[-0.04em] sm:text-[60px] lg:text-[72px]">
      {lines.map((words, li) => (
        <span key={li} className="block">
          {words.map((w, wi) => (
            <span key={wi} className="inline-block overflow-hidden pb-1 align-bottom">
              <span className="word-in inline-block" style={{ animationDelay: `${120 + k++ * 70}ms` }}>{w}&nbsp;</span>
            </span>
          ))}
        </span>
      ))}
    </h1>
  );
}

const STAGES = [
  { at: 0.16, n: "01", t: "Show it", body: "Point your camera at any old device: a phone, a mouse, a router, a controller." },
  { at: 0.42, n: "02", t: "Identify", body: "Gemini names the device and every part: the ones you can see and the ones almost certainly inside." },
  { at: 0.68, n: "03", t: "Sort", body: "Each part is marked: green to reuse, orange to recycle, yellow when it needs careful handling." },
  { at: 0.86, n: "04", t: "Drop off", body: "See exactly where each part goes, with real drop-off locations around Oakville." },
];

function Story() {
  const wrap = useRef<HTMLDivElement>(null);
  const progress = useRef(0);
  const [p, setP] = useState(0);
  const [device, setDevice] = useState<HeroDevice>("phone");

  useEffect(() => {
    const on = () => {
      const r = wrap.current!.getBoundingClientRect();
      const v = Math.min(1, Math.max(0, -r.top / (r.height - window.innerHeight)));
      progress.current = v;
      setP(Math.round(v * 100) / 100);
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => { window.removeEventListener("scroll", on); window.removeEventListener("resize", on); };
  }, []);

  const stage = STAGES.reduce((acc, s, i) => (p >= s.at ? i : acc), -1);
  const intro = 1 - Math.min(1, Math.max(0, (p - 0.04) / 0.1));

  return (
    <section ref={wrap} className="relative h-[460vh]">
      <div className="sticky top-0 h-[100svh] overflow-hidden">
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-[70vh] w-[70vh] -translate-x-[10%] -translate-y-1/2 rounded-full bg-cu/[0.07] blur-[120px]" />
        <div className="relative mx-auto grid h-full max-w-[1280px] grid-rows-[auto_minmax(0,1fr)] px-6 pt-20 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] lg:grid-rows-1 lg:pt-0">
          {/* left: words */}
          <div className="relative z-10 flex flex-col justify-center">
            <div style={{ opacity: intro, transform: `translateY(${(1 - intro) * -30}px)` }} className={intro < 0.02 ? "pointer-events-none" : ""}>
              <p className="mb-7 inline-flex items-center gap-2 rounded-full bg-white/10 px-[15px] py-[7px] text-[14px] font-medium text-white/90 shadow-[inset_0_0_0_1px_rgb(255_255_255/.2)] backdrop-blur-md">
                Hack the Ridge 2026 · Oakville, Ontario
              </p>
              <SplitHead lines={[["See", "what's", "inside"], [<span key="b" className="text-white/60">before</span>, <span key="y" className="text-white/60">you</span>], [<span key="t" className="text-white/60">toss</span>, <span key="i" className="text-white/60">it.</span>]]} />
              <p className="fade-in mt-6 max-w-[540px] text-[18px] leading-relaxed text-white/80" style={{ animationDelay: "700ms" }}>
                Point your camera at any old device. Gemini identifies it and its parts, and a 3D model shows what to reuse, what to recycle and what's hazardous.
              </p>
              <div className="fade-in mt-8 flex flex-wrap items-center gap-3" style={{ animationDelay: "850ms" }}>
                <Button size="lg" href="#/app/scan" arrow>Scan a device</Button>
                <Button size="lg" variant="ghost" className="!bg-black/40 !text-white backdrop-blur-md hover:!bg-black/60" href="#city">Drop-off map</Button>
              </div>
              <div className="fade-in mt-14 hidden items-center gap-3 text-[13px] text-muted lg:flex" style={{ animationDelay: "1100ms" }}>
                <span className="relative h-8 w-5 rounded-full border border-text/25"><span className="wheel-dot absolute left-1/2 top-1.5 h-1.5 w-1 -translate-x-1/2 rounded-full bg-cu" /></span>
                Scroll to take it apart
              </div>
            </div>

            {/* stage captions along a copper trace */}
            <div className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2" style={{ opacity: 1 - intro }}>
              <div className="relative pl-10">
                <div className="absolute left-[7px] top-2 h-[calc(100%-8px)] w-px bg-text/10" />
                <div className="absolute left-[7px] top-2 w-px bg-cu shadow-[0_0_10px_rgb(240_116_62)] transition-[height] duration-300" style={{ height: `${Math.max(0, Math.min(1, (p - 0.16) / 0.74)) * 100}%` }} />
                {STAGES.map((s, i) => {
                  const on = i === stage;
                  return (
                    <div key={s.n} className="relative py-4">
                      <span className={`absolute -left-[37px] top-[26px] h-3 w-3 rounded-full border transition-all duration-500 ${i <= stage ? "border-cu bg-cu shadow-[0_0_12px_rgb(240_116_62)]" : "border-text/25 bg-shell"}`} />
                      <div className={`transition-all duration-500 ${on ? "opacity-100" : i < stage ? "opacity-35" : "opacity-20"}`}>
                        <div className="font-mono text-[12px] text-muted">{s.n}</div>
                        <div className={`font-display leading-none transition-all duration-500 ${on ? "text-[52px]" : "text-[28px]"}`}>{s.t}</div>
                        <div className={`expand`} data-open={on}><div><p className="max-w-sm pt-3 text-[16px] leading-relaxed text-[#d4d4d8]">{s.body}</p></div></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* right: the device */}
          <div className="relative min-h-0">
            <HeroScene progress={progress} device={device} />
            <div className="absolute bottom-8 left-1/2 z-10 -translate-x-1/2">
              <Segmented value={device} onChange={setDevice} options={[{ value: "phone", label: "Old phone" }, { value: "mouse", label: "Wired mouse" }]} />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

const LEGEND = [
  { color: "#4ade80", t: "Reuse", d: "Parts that still work as-is: screens, cameras, speakers, switches, motors, cables." },
  { color: "#f0743e", t: "Recycle", d: "No practical reuse, but full of copper, gold and aluminium. A certified e-waste drop-off recovers them." },
  { color: "#facc15", t: "Hazardous", d: "Batteries and similar parts that must never go in the garbage. The Halton depot takes them." },
];

/** Legend card: a spotlight in the fate's colour follows the cursor and the card tilts toward it. */
function GlowCard({ color, children }: { color: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const move = (e: RPointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el || e.pointerType !== "mouse") return;
    const r = el.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
    el.style.setProperty("--mx", `${x * 100}%`);
    el.style.setProperty("--my", `${y * 100}%`);
    if (!prefersReduced()) el.style.transform = `perspective(900px) rotateX(${(0.5 - y) * 8}deg) rotateY(${(x - 0.5) * 10}deg) translateY(-4px)`;
  };
  const leave = () => { if (ref.current) ref.current.style.transform = ""; };
  return (
    <div ref={ref} onPointerMove={move} onPointerLeave={leave} className="glow-card h-full rounded-[22px] bg-raise p-7" style={{ "--c": color } as CSSProperties}>
      <div className="relative">{children}</div>
    </div>
  );
}

/** Wraps a button so it leans toward the cursor. */
function Magnetic({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const move = (e: RPointerEvent<HTMLSpanElement>) => {
    const el = ref.current;
    if (!el || e.pointerType !== "mouse" || prefersReduced()) return;
    const r = el.getBoundingClientRect();
    el.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * 0.22}px, ${(e.clientY - r.top - r.height / 2) * 0.3}px)`;
  };
  const leave = () => { if (ref.current) ref.current.style.transform = ""; };
  return <span ref={ref} onPointerMove={move} onPointerLeave={leave} className="inline-block transition-transform duration-300 ease-[cubic-bezier(.2,.7,.2,1)]">{children}</span>;
}

/** A soft copper light that trails the cursor over the circuit background. */
function CursorGlow() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (prefersReduced() || !window.matchMedia("(pointer: fine)").matches) return;
    let x = window.innerWidth / 2, y = window.innerHeight / 2, tx = x, ty = y, raf = 0;
    const move = (e: PointerEvent) => { tx = e.clientX; ty = e.clientY; if (ref.current) ref.current.style.opacity = "1"; };
    const tick = () => {
      x += (tx - x) * 0.1; y += (ty - y) * 0.1;
      if (ref.current) ref.current.style.transform = `translate3d(${x - 320}px, ${y - 320}px, 0)`;
      raf = requestAnimationFrame(tick);
    };
    window.addEventListener("pointermove", move, { passive: true });
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("pointermove", move); };
  }, []);
  return <div ref={ref} aria-hidden className="pointer-events-none fixed left-0 top-0 z-[1] h-[640px] w-[640px] rounded-full opacity-0 transition-opacity duration-700" style={{ background: "radial-gradient(circle, rgb(240 116 62 / .09), transparent 62%)" }} />;
}

const DEVICES = ["Old phones", "Wired mice", "Routers", "Game controllers", "Keyboards", "Chargers", "Headphones", "Remotes", "Webcams", "Tablets"];

/** Endless strip of the kinds of things people bring. Two identical copies, each ending in one gap, so -50% loops seamlessly. */
function Marquee() {
  const copy = (
    <div className="flex shrink-0 items-center">
      {DEVICES.map((d) => (
        <span key={d} className="flex items-center whitespace-nowrap pr-8 text-[clamp(24px,3.2vw,40px)] font-semibold tracking-[-0.035em] text-text/75">
          {d}<i className="ml-8 h-2 w-2 rounded-full bg-cu shadow-[0_0_14px_rgb(240_116_62)]" />
        </span>
      ))}
    </div>
  );
  return (
    <div className="marquee mt-28 overflow-hidden py-4" aria-hidden>
      <div className="marquee-track flex w-max">{copy}{copy}</div>
    </div>
  );
}

export function Landing() {
  const [scrolled, setScrolled] = useState(false);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const on = () => {
      setScrolled(window.scrollY > 20);
      const max = document.documentElement.scrollHeight - window.innerHeight;
      if (bar.current) bar.current.style.transform = `scaleX(${max > 0 ? Math.min(1, window.scrollY / max) : 0})`;
    };
    on();
    window.addEventListener("scroll", on, { passive: true });
    window.addEventListener("resize", on);
    return () => { window.removeEventListener("scroll", on); window.removeEventListener("resize", on); };
  }, []);

  return (
    <div className="relative min-h-screen overflow-x-clip">
      {/* living background */}
      <div className="pointer-events-none fixed inset-0 z-0">
        <CircuitBg />
      </div>
      <CursorGlow />

      <header className={`header-in fixed inset-x-0 top-0 z-50 transition-colors duration-300 ${scrolled ? "bg-shell/[0.88] backdrop-blur-md" : ""}`}>
        <div className="mx-auto flex items-center justify-between gap-3 px-[clamp(16px,4vw,32px)] py-3">
          <Logo />
          <nav className="flex items-center gap-1 rounded-full p-1 text-[14px] font-medium">
            <a href="#how" className="nav-link hidden rounded-full px-3.5 py-[7px] text-text/80 hover:text-text md:block">How it sorts</a>
            <a href="#city" className="nav-link hidden rounded-full px-3.5 py-[7px] text-text/80 hover:text-text md:block">Drop-offs</a>
            <Button size="sm" href="#/app/scan" arrow className="ml-1">Open the app</Button>
          </nav>
        </div>
        {/* scroll progress, drawn as a copper trace */}
        <div ref={bar} aria-hidden className="absolute inset-x-0 bottom-0 h-px origin-left bg-cu shadow-[0_0_10px_rgb(240_116_62)]" style={{ transform: "scaleX(0)" }} />
      </header>

      <main className="relative z-10">
        <Story />

        <section id="how" className="mx-auto flex max-w-[1180px] flex-col items-center gap-14 px-6 pt-28 text-center">
          <RiseHead className="mx-auto max-w-[16ch] text-[clamp(30px,4.4vw,48px)] font-semibold leading-[1.08] tracking-[-0.035em]" parts={[{ t: "Every part gets a colour." }, { t: "Each one says what's next.", muted: true }]} />
          <div className="grid w-full gap-3 text-left md:grid-cols-3">
            {LEGEND.map((l, i) => (
              <Reveal key={l.t} delay={i * 120} className="h-full">
                <GlowCard color={l.color}>
                  <span className="fate-dot relative block h-3 w-3 rounded-full" style={{ background: l.color, boxShadow: `0 0 18px ${l.color}` }} />
                  <div className="mt-6 text-[34px] font-semibold leading-none tracking-[-0.035em]" style={{ color: l.color }}>{l.t}</div>
                  <p className="mt-3 text-[15px] leading-relaxed text-muted">{l.d}</p>
                </GlowCard>
              </Reveal>
            ))}
          </div>
        </section>

        <Marquee />

        <section id="city" className="pt-20">
          <div className="mx-auto max-w-[1180px] px-6">
            <Reveal>
              <div className="flex flex-wrap items-end justify-between gap-6">
                <RiseHead className="max-w-[16ch] text-[clamp(30px,4.4vw,48px)] font-semibold leading-[1.08] tracking-[-0.035em]" parts={[{ t: "Whatever's left," }, { t: "drop it off right.", muted: true }]} />
                <p className="max-w-sm text-[15px] text-muted">Real electronics drop-offs around Oakville, from the official Recycle My Electronics finder and Halton Region. Click a pin for hours and directions.</p>
              </div>
            </Reveal>
          </div>
          <Reveal delay={150} className="mx-auto mt-10 max-w-[1180px] px-6">
            <DropoffMap />
          </Reveal>
        </section>

        <section className="relative overflow-hidden pb-8 pt-32">
          <div aria-hidden className="cta-aurora pointer-events-none absolute left-1/2 top-[58%] h-[560px] w-[min(1100px,130vw)] -translate-x-1/2 -translate-y-1/2" />
          <Reveal className="relative mx-auto max-w-[1280px] px-6 text-center">
            <div className="mb-10 flex justify-center"><span className="ring-glow float-y relative rounded-[28px] bg-raise px-[26px] py-[34px] shadow-[0_0_0_1px_#333,0_20px_60px_rgb(0_0_0/.25)]"><DotOrb big /></span></div>
            <RiseHead className="mx-auto max-w-[18ch] text-[clamp(34px,5vw,56px)] font-semibold leading-[1.05] tracking-[-0.04em]" parts={[{ t: "Got a drawer of old electronics?" }, { t: "Show us one.", muted: true }]} />
            <p className="mx-auto mt-5 max-w-md text-[17px] text-[#d4d4d8]">In under a minute you'll know what's inside and where every part should go.</p>
            <div className="mt-9 flex flex-wrap justify-center gap-3">
              <Magnetic><Button size="lg" href="#/app/scan" arrow>Scan a device</Button></Magnetic>
              <Magnetic><Button size="lg" variant="secondary" href="#/app/place">See drop-off locations</Button></Magnetic>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="relative z-10 mx-auto mt-24 flex max-w-[1180px] flex-wrap justify-between gap-x-6 gap-y-2 border-t border-raise px-6 pb-10 pt-7 text-[12.5px] text-muted">
        <p className="m-0">ReCircuit · built in one day at Hack the Ridge 2026. Parts come from Gemini and are estimates; suggested uses and sample requests are labelled as such.</p>
        <p className="m-0">Drop-offs: Recycle My Electronics, Halton Region · map © OpenStreetMap</p>
      </footer>
    </div>
  );
}
