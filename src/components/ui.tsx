import { Fragment, type ReactNode } from "react";

/* Buttons, adapted from Conduit: solid near-white primary with an inner highlight and one shine sweep,
   hairline secondary, text-only ghost. */
type Variant = "primary" | "secondary" | "ghost";
const BASE =
  "group relative inline-flex select-none items-center justify-center gap-2 overflow-hidden whitespace-nowrap rounded-lg font-medium transition-all duration-200 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40";
const SIZES = { sm: "h-8 px-3 text-[13px]", md: "h-10 px-4 text-[14px]", lg: "h-12 px-5 text-[15px]" };
const VARIANTS: Record<Variant, string> = {
  primary:
    "bg-ink text-shell shadow-[inset_0_1px_0_rgb(255_255_255/0.6),0_1px_2px_rgb(0_0_0/0.4)] hover:bg-white hover:shadow-[inset_0_1px_0_rgb(255_255_255/0.6),0_8px_30px_-8px_rgb(217_140_95/0.5)]",
  secondary: "bg-raise text-text ring-1 ring-inset ring-text/12 hover:bg-[#1a1a1d] hover:ring-text/20",
  ghost: "text-text/65 hover:bg-text/[0.06] hover:text-text",
};

export function Arrow() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5 transition-transform duration-200 group-hover:translate-x-0.5" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round">
      <path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" />
    </svg>
  );
}

export function Button({
  variant = "primary", size = "md", href, onClick, children, arrow, className = "", disabled, download,
}: {
  variant?: Variant; size?: keyof typeof SIZES; href?: string; onClick?: () => void; children: ReactNode;
  arrow?: boolean; className?: string; disabled?: boolean; download?: string;
}) {
  const cls = `${BASE} ${SIZES[size]} ${VARIANTS[variant]} ${className}`;
  const inner = (
    <>
      {variant === "primary" && (
        <span className="pointer-events-none absolute inset-y-0 -left-1/2 w-1/3 -skew-x-12 bg-white/50 opacity-0 blur-md transition-all duration-700 group-hover:left-[120%] group-hover:opacity-100" />
      )}
      <span className="relative inline-flex items-center gap-2">
        {children}
        {arrow && <Arrow />}
      </span>
    </>
  );
  if (href && !disabled) return <a href={href} className={cls} onClick={onClick} download={download}>{inner}</a>;
  return <button type="button" className={cls} onClick={onClick} disabled={disabled}>{inner}</button>;
}

/** The logo: a single trace with a bend, ending in a copper via. */
export function Logo({ small }: { small?: boolean }) {
  return (
    <a href="#/" className="inline-flex items-center gap-2">
      <svg viewBox="0 0 24 24" className={small ? "h-5 w-5" : "h-6 w-6"} fill="none">
        <circle cx="3.5" cy="17" r="2.2" stroke="currentColor" strokeWidth="1.6" className="text-text/70" />
        <path d="M5.7 17H10l5-10h3.3" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="text-text/70" />
        <circle cx="20.5" cy="7" r="2.4" className="fill-cu" />
      </svg>
      <span className="text-[16px] font-semibold tracking-tight">ReCircuit</span>
    </a>
  );
}

/** The quirk: the flow is a copper trace. Each step is a via; finished trace turns copper. */
export const FLOW = [
  { id: "scan", label: "Scan & identify" },
  { id: "guide", label: "Take it apart" },
  { id: "place", label: "Drop off" },
];

export function Trace({ active }: { active: string }) {
  const idx = FLOW.findIndex((f) => f.id === active);
  return (
    <nav className="flex items-center" aria-label="Steps">
      {FLOW.map((f, i) => (
        <Fragment key={f.id}>
          {i > 0 && <span className={`h-px w-6 transition-colors duration-500 lg:w-10 ${i <= idx ? "bg-cu" : "bg-text/15"}`} />}
          <a href={`#/app/${f.id}`} className="group flex items-center gap-2 rounded-md px-1.5 py-1">
            <span
              className={`h-2.5 w-2.5 rounded-full border transition-all duration-300 ${
                i < idx ? "border-cu bg-cu" : i === idx ? "via-on border-cu bg-shell" : "border-text/25 bg-shell group-hover:border-text/50"
              }`}
            />
            <span className={`hidden text-[13px] sm:inline ${i === idx ? "text-text" : "text-text/45 group-hover:text-text/80"}`}>{f.label}</span>
          </a>
        </Fragment>
      ))}
    </nav>
  );
}

export function Segmented<T extends string>({ options, value, onChange }: { options: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  const idx = Math.max(0, options.findIndex((o) => o.value === value));
  return (
    <div className="relative grid rounded-lg bg-text/[0.06] p-[3px]" style={{ gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }}>
      <span
        className="absolute bottom-[3px] left-[3px] top-[3px] rounded-md bg-raise shadow-[0_1px_2px_rgb(0_0_0/0.6),inset_0_1px_0_rgb(255_255_255/0.05)] transition-transform duration-300 ease-[cubic-bezier(.2,.7,.2,1)]"
        style={{ width: `calc((100% - 6px) / ${options.length})`, transform: `translateX(${idx * 100}%)` }}
      />
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)}
          className={`relative z-10 whitespace-nowrap px-3 py-1.5 text-[13px] transition-colors ${o.value === value ? "font-medium text-text" : "text-text/50 hover:text-text"}`}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Switch({ on, onChange, label, hint }: { on: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <button type="button" onClick={() => onChange(!on)} className="group flex items-center gap-3 text-left">
      <span className={`relative h-5 w-9 shrink-0 rounded-full transition-colors duration-300 ${on ? "bg-cu" : "bg-text/15"}`}>
        <span className={`absolute top-0.5 h-4 w-4 rounded-full bg-ink shadow transition-transform duration-300 ${on ? "translate-x-[18px]" : "translate-x-0.5"}`} />
      </span>
      <span>
        <span className="block text-[14px]">{label}</span>
        {hint && <span className="block text-[12px] text-text/45">{hint}</span>}
      </span>
    </button>
  );
}

export function Dots({ n, of = 3 }: { n: number; of?: number }) {
  return (
    <span className="inline-flex gap-1" title={`${n} of ${of}`}>
      {Array.from({ length: of }).map((_, i) => <span key={i} className={`h-1.5 w-1.5 rounded-full ${i < n ? "bg-text" : "bg-text/15"}`} />)}
    </span>
  );
}

/** Page header: one serif line, one plain sentence. */
export function PageHead({ title, sub, aside }: { title: ReactNode; sub?: ReactNode; aside?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-display text-[40px] leading-[1.05] tracking-tight md:text-[48px]">{title}</h1>
        {sub && <p className="mt-2 max-w-xl text-[15px] leading-relaxed text-text/55">{sub}</p>}
      </div>
      {aside}
    </div>
  );
}

export function Mono({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`font-mono text-[12px] text-text/45 ${className}`}>{children}</span>;
}
