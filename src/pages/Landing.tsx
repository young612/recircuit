import { useEffect, useRef, useState, type ReactNode } from "react";
import { CircuitBg } from "../components/CircuitBg";
import { DropoffMap } from "../components/DropoffMap";
import { HeroScene, type HeroDevice } from "../components/HeroScene";
import { Button, DotOrb, Logo, Segmented } from "../components/ui";

function Reveal({ children, delay = 0, className = "" }: { children: ReactNode; delay?: number; className?: string }) {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!el) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && (setShown(true), io.disconnect()), { threshold: 0.15 });
    io.observe(el);
    return () => io.disconnect();
  }, [el]);
  return (
    <div ref={setEl} className={`transition-[opacity,transform] duration-1000 ease-[cubic-bezier(.2,.7,.2,1)] ${shown ? "translate-y-0 opacity-100" : "translate-y-10 opacity-0"} ${className}`} style={{ transitionDelay: `${delay}ms` }}>
      {children}
    </div>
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
  { at: 0.16, n: "01", t: "Show it", body: "Point your camera at any electronic device. Laptops, chargers, speakers, keyboards, cameras, toys: if it has a circuit, it works." },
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
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-[70vh] w-[70vh] -translate-x-[10%] -translate-y-1/2 rounded-full bg-[radial-gradient(circle,rgb(240_116_62/0.08)_0%,rgb(240_116_62/0.03)_40%,transparent_70%)]" />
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
              <span className="mb-2 block text-center text-[12px] text-muted">Examples. Scan works on any device.</span>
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

export function Landing() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 20);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  return (
    <div className="relative min-h-screen overflow-x-clip">
      {/* living background */}
      <div className="pointer-events-none fixed inset-0 z-0">
        <CircuitBg />
      </div>

      <header className={`fixed inset-x-0 top-0 z-50 transition-colors duration-300 ${scrolled ? "bg-shell/[0.88] backdrop-blur-md" : ""}`}>
        <div className="mx-auto flex items-center justify-between gap-3 px-[clamp(16px,4vw,32px)] py-3">
          <Logo />
          <nav className="flex items-center gap-1 rounded-full p-1 text-[14px] font-medium">
            <a href="#how" className="hidden rounded-full px-3.5 py-[7px] text-text/80 hover:text-text md:block">How it sorts</a>
            <a href="#city" className="hidden rounded-full px-3.5 py-[7px] text-text/80 hover:text-text md:block">Drop-offs</a>
            <Button size="sm" href="#/app/scan" arrow className="ml-1">Open the app</Button>
          </nav>
        </div>
      </header>

      <main className="relative z-10">
        <Story />

        <section id="how" className="mx-auto flex max-w-[1180px] flex-col items-center gap-14 px-6 pt-28 text-center">
          <Reveal>
            <h2 className="mx-auto max-w-[16ch] text-[clamp(30px,4.4vw,48px)] font-semibold leading-[1.08] tracking-[-0.035em]">Every part gets a colour. <span className="text-muted">Each one says what's next.</span></h2>
          </Reveal>
          <div className="grid w-full gap-3 text-left md:grid-cols-3">
            {LEGEND.map((l, i) => (
              <Reveal key={l.t} delay={i * 100} className="h-full">
                <div className="h-full rounded-[22px] bg-raise p-7">
                  <span className="block h-3 w-3 rounded-full" style={{ background: l.color, boxShadow: `0 0 18px ${l.color}` }} />
                  <div className="mt-6 text-[34px] font-semibold leading-none tracking-[-0.035em]" style={{ color: l.color }}>{l.t}</div>
                  <p className="mt-3 text-[15px] leading-relaxed text-muted">{l.d}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </section>

        <section id="city" className="pt-28">
          <div className="mx-auto max-w-[1180px] px-6">
            <Reveal>
              <div className="flex flex-wrap items-end justify-between gap-6">
                <h2 className="max-w-[16ch] text-[clamp(30px,4.4vw,48px)] font-semibold leading-[1.08] tracking-[-0.035em]">Whatever's left, <span className="text-muted">drop it off right.</span></h2>
                <p className="max-w-sm text-[15px] text-muted">Real electronics drop-offs around Oakville, from the official Recycle My Electronics finder and Halton Region. Click a pin for hours and directions.</p>
              </div>
            </Reveal>
          </div>
          <Reveal delay={150} className="mx-auto mt-10 max-w-[1180px] px-6">
            <DropoffMap />
          </Reveal>
        </section>

        <section className="relative overflow-hidden pb-8 pt-32">
                    <Reveal className="relative mx-auto max-w-[1280px] px-6 text-center">
            <div className="mb-10 flex justify-center"><span className="rounded-[28px] bg-raise px-[26px] py-[34px] shadow-[0_0_0_1px_#333,0_20px_60px_rgb(0_0_0/.25)]"><DotOrb big /></span></div>
            <h2 className="mx-auto max-w-[18ch] text-[clamp(34px,5vw,56px)] font-semibold leading-[1.05] tracking-[-0.04em]">Got a drawer of old electronics? <span className="text-muted">Show us one.</span></h2>
            <p className="mx-auto mt-5 max-w-md text-[17px] text-[#d4d4d8]">In under a minute you'll know what's inside and where every part should go.</p>
            <div className="mt-9 flex justify-center gap-3">
              <Button size="lg" href="#/app/scan" arrow>Scan a device</Button>
              <Button size="lg" variant="secondary" href="#/app/place">See drop-off locations</Button>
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
