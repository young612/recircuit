import { DropoffMap } from "../components/DropoffMap";
import { useState, type CSSProperties } from "react";
import { Icon } from "../components/ui";
import { useStore } from "../store";
import { FATE, type Fate } from "../teardown";

const WHERE: Record<Fate, string> = {
  reuse: "Keep these, give them to a maker, or donate the working device (green pins).",
  recycle: "Any store drop-off or the Halton depot takes these (white and orange pins).",
  hazardous: "Take these to the Halton Waste Management Site (orange pin). Don't put batteries in the garbage.",
};

export function Place() {
  const { s } = useStore();
  const td = s.teardown;
  const fates: Fate[] = ["hazardous", "recycle", "reuse"];
  const [open, setOpen] = useState(() => window.innerWidth >= 768); // collapsed on phones so the map shows

  // Plume's KPI glass, over the map: what your scan needs and where each kind goes
  const overlay = td ? (
    <div className="glass flex w-[330px] max-w-full flex-col gap-2.5 px-[18px] py-4">
      <div className="flex items-center justify-between gap-2">
        <p className="truncate text-[13px] font-medium text-muted">From your scan · {td.name}</p>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} aria-label={open ? "Collapse" : "Expand"} className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-muted hover:bg-raise hover:text-text">
          <Icon name="chevron" className="chev h-3.5 w-3.5" />
        </button>
      </div>
      <div className="kpi-big">{td.parts.length}<span>parts to place</span></div>
      <div className="share-bar">
        {fates.map((f) => <i key={f} style={{ width: `${(td.parts.filter((p) => p.fate === f).length / Math.max(1, td.parts.length)) * 100}%`, background: FATE[f].color }} />)}
      </div>
      <div className="expand" data-open={open}>
        <div>
          <ul className="flex flex-col gap-2 pt-1">
            {fates.map((f) => {
              const parts = td.parts.filter((p) => p.fate === f);
              if (!parts.length) return null;
              return (
                <li key={f} className="verdict !gap-1 !bg-shell/70" style={{ "--c": FATE[f].color } as CSSProperties}>
                  <span className="flex items-center justify-between text-[13px] font-semibold" style={{ color: FATE[f].color }}>{FATE[f].label}<span className="font-mono text-[12px]">{parts.length}</span></span>
                  <span className="text-[12px] leading-snug text-[#d4d4d8]">{WHERE[f]}</span>
                  <span className="text-[11.5px] leading-snug text-muted">{parts.map((p) => p.name).join(" · ")}</span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </div>
  ) : (
    <a href="#/app/scan" className="glass group flex w-[330px] max-w-full items-center gap-3 px-[18px] py-4">
      <span className="flex-1">
        <span className="block text-[15px] font-semibold tracking-[-0.01em]">Scan a device first</span>
        <span className="block text-[13px] text-muted">We'll sort its parts and show where each one goes.</span>
      </span>
      <span className="grid h-9 w-9 place-items-center rounded-full bg-ink text-shell transition-transform group-hover:translate-x-0.5"><Icon name="chevron" className="h-4 w-4" /></span>
    </a>
  );

  return (
    <div className="page-in">
      <DropoffMap full overlay={overlay} />
    </div>
  );
}
