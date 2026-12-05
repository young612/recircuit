import type { ReactNode } from "react";

/* Buttons, from Plume (Donna): pill-shaped, ink primary, grey secondary, dashed ghost.
   A primary button with an arrow carries it in a round dark badge, like Plume's hero button. */
type Variant = "primary" | "secondary" | "ghost";
const BASE =
  "group relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full font-medium transition-[background,transform] duration-150 active:translate-y-px disabled:pointer-events-none disabled:opacity-45";
const SIZES = { sm: "h-9 px-4 text-[13.5px]", md: "h-11 px-5 text-[15px]", lg: "h-12 px-[22px] text-[15px]" };
const VARIANTS: Record<Variant, string> = {
  primary: "bg-ink text-shell hover:bg-[#cfcfcf]",
  secondary: "bg-raise text-text hover:bg-line",
  ghost: "text-text/80 hover:bg-raise hover:text-text",
};

export function Arrow({ badge }: { badge?: boolean }) {
  const svg = (
    <svg viewBox="0 0 16 16" className={`${badge ? "h-3.5 w-3.5" : "h-3.5 w-3.5"} transition-transform duration-200 group-hover:translate-x-0.5`} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" />
    </svg>
  );
  return badge ? <span className="-mr-[14px] grid h-8 w-8 place-items-center rounded-full bg-shell text-text">{svg}</span> : svg;
}

export function Button({
  variant = "primary", size = "md", href, onClick, children, arrow, className = "", disabled, download,
}: {
  variant?: Variant; size?: keyof typeof SIZES; href?: string; onClick?: () => void; children: ReactNode;
  arrow?: boolean; className?: string; disabled?: boolean; download?: string;
}) {
  const badge = arrow && variant === "primary" && size !== "sm";
  const cls = `${BASE} ${SIZES[size]} ${VARIANTS[variant]} ${badge ? "gap-3" : ""} ${className}`;
  const inner = (
    <>
      {children}
      {arrow && <Arrow badge={badge} />}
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
      <span className="text-[16px] font-semibold tracking-[-0.01em]">ReCircuit</span>
    </a>
  );
}

const ICONS = {
  camera: "M2.5 5.5h2.2l1.2-1.8h4.2l1.2 1.8h2.2v7.3h-11zM8 11.3a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6z",
  upload: "M8 10.5V3m0 0L5 6m3-3 3 3M3 10v2.5h10V10",
  check: "M3.5 8.5 6.5 11.5 12.5 4.5",
  chevron: "M6 4l4 4-4 4",
  phone: "M5 1.8h6v12.4H5zM7.2 12.2h1.6",
  mouse: "M8 1.8a4 4 0 0 1 4 4v4.4a4 4 0 0 1-8 0V5.8a4 4 0 0 1 4-4zM8 1.8v3.6",
  laptop: "M3.5 3.5h9v6.5h-9zM1.5 12.5h13",
  case: "M4.5 4.5h7a3 3 0 0 1 3 3v1a3 3 0 0 1-3 3h-7a3 3 0 0 1-3-3v-1a3 3 0 0 1 3-3zM1.5 7.5h13",
  pin: "M8 14.2s4.5-4.1 4.5-7.4a4.5 4.5 0 0 0-9 0c0 3.3 4.5 7.4 4.5 7.4zM8 8.3a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z",
  scan: "M2.5 5.5v-3h3M10.5 2.5h3v3M13.5 10.5v3h-3M5.5 13.5h-3v-3M5 8h6",
  close: "M4 4l8 8M12 4l-8 8",
  info: "M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 7.2v3.6M8 5.2v.1",
  warn: "M8 2.2 14.3 13H1.7zM8 6.5v3M8 11.3v.1",
  map: "M1.8 4 6 2.2l4 1.8 4.2-1.8V12L10 13.8 6 12l-4.2 1.8zM6 2.2V12M10 4v9.8",
  sidebar: "M2.5 3h11v10h-11zM6 3v10",
  home: "M2.5 7 8 2.5 13.5 7v6.5h-11zM6.5 13.5V9.5h3v4",
  tools: "M10.4 2.3a2.6 2.6 0 0 0-2.2 3.6L2.6 11.5l1.9 1.9 5.6-5.6a2.6 2.6 0 0 0 3.6-2.2l-1.6 1.1-1.5-.5-.5-1.5z",
} as const;

export function Icon({ name, className = "h-4 w-4" }: { name: keyof typeof ICONS; className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d={ICONS[name]} />
    </svg>
  );
}

export function Segmented<T extends string>({ options, value, onChange }: { options: { value: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div className="inline-flex items-center gap-1 rounded-full bg-raise p-1">
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)} aria-pressed={o.value === value}
          className={`whitespace-nowrap rounded-full px-3.5 py-1.5 text-[13.5px] font-medium transition-colors ${o.value === value ? "bg-shell text-text shadow-[0_1px_3px_rgb(0_0_0/.3)]" : "text-muted hover:text-text"}`}>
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

/** Plume's brand mark (four dots, the last one hot), next to the ReCircuit trace. */
export function DotOrb({ big }: { big?: boolean }) {
  return <span className={`dot-orb ${big ? "big" : ""}`} aria-hidden><i /><i /><i /><i /></span>;
}

export function Mono({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <span className={`font-mono text-[12px] text-text/45 ${className}`}>{children}</span>;
}
