import { useEffect, useState } from "react";
import { Icon, Logo } from "./components/ui";
import { DROPOFFS } from "./data";
import { Guide } from "./pages/Guide";
import { Landing } from "./pages/Landing";
import { Place } from "./pages/Place";
import { Scan } from "./pages/Scan";
import { useStore } from "./store";
import { FATE, type Fate } from "./teardown";

function useHash() {
  const get = () => window.location.hash.replace(/^#/, "") || "/";
  const [h, setH] = useState(get);
  useEffect(() => {
    const on = () => { setH(get()); window.scrollTo({ top: 0 }); };
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return h;
}

const NAV = [
  { id: "scan", label: "Scan & identify", icon: "scan" },
  { id: "guide", label: "Take it apart", icon: "tools" },
  { id: "place", label: "Drop-off map", icon: "map" },
] as const;
const FATES: Fate[] = ["reuse", "recycle", "hazardous"];

/* Plume's rail: full-height left sidebar, icon nav, quiet sections, a footer pinned at the bottom. */
function Rail({ page }: { page: string }) {
  const { s } = useStore();
  const td = s.teardown;
  const [collapsed, setCollapsed] = useState(false);
  const hide = collapsed ? "lg:hidden" : "";
  return (
    <nav aria-label="ReCircuit"
      className={`sticky top-0 z-[900] flex flex-wrap items-center gap-1 border-b border-line bg-well px-3 py-2 lg:h-screen lg:flex-col lg:flex-nowrap lg:items-stretch lg:gap-1.5 lg:border-b-0 lg:border-r lg:px-2.5 lg:pb-3 lg:pt-2.5 ${collapsed ? "lg:w-[60px]" : "lg:w-[264px]"} transition-[width] duration-200`}>
      <div className={`flex min-h-10 items-center justify-between gap-2 lg:pb-1.5 lg:pl-2 ${collapsed ? "lg:flex-col lg:pl-0" : ""}`}>
        <span className={collapsed ? "lg:[&_span]:hidden" : ""}><Logo /></span>
        <button type="button" onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className="hidden h-[34px] w-[34px] place-items-center rounded-lg text-muted hover:bg-raise hover:text-text lg:grid">
          <Icon name="sidebar" className="h-[18px] w-[18px]" />
        </button>
      </div>
      <a href="#/" className={`hidden items-center gap-2.5 rounded-[10px] px-2 py-1.5 hover:bg-raise lg:flex ${collapsed ? "lg:justify-center lg:px-0" : ""}`}>
        <span className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-[7px] bg-text text-[12.5px] font-semibold text-shell">OK</span>
        <span className={`truncate text-[14px] font-semibold ${hide}`}>Oakville, Ontario</span>
      </a>

      <div className="ml-auto flex gap-px lg:ml-0 lg:flex-col lg:pb-2 lg:pt-1">
        {NAV.map((n) => {
          const on = n.id === page;
          return (
            <a key={n.id} href={`#/app/${n.id}`} aria-current={on ? "page" : undefined}
              className={`group flex min-h-9 items-center gap-2.5 whitespace-nowrap rounded-[9px] px-2.5 text-[14px] ${on ? "bg-raise font-medium text-text" : "text-[#d4d4d8] hover:bg-raise hover:text-text"} ${collapsed ? "lg:justify-center lg:px-0" : ""}`}>
              <Icon name={n.icon} className={`h-4 w-4 shrink-0 ${on ? "text-text" : "text-muted group-hover:text-text"}`} />
              <span className={`hidden sm:inline ${hide}`}>{n.label}</span>
            </a>
          );
        })}
      </div>

      <div className={`thin-scroll -mx-2.5 hidden min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-2.5 lg:flex ${hide}`}>
        <section className="flex flex-col gap-px">
          <span className="px-2.5 pb-1 pt-1.5 text-[12px] font-medium text-muted">{td ? "Your scan" : "No scan yet"}</span>
          {td ? (
            <>
              <a href="#/app/scan" className="flex min-h-8 items-center gap-2.5 rounded-[9px] px-2.5 text-[13.5px] text-[#d4d4d8] hover:bg-raise hover:text-text">
                <span className="truncate">{td.name}</span><span className="ml-auto font-mono text-[11.5px] text-muted">{td.parts.length}</span>
              </a>
              {FATES.map((f) => (
                <div key={f} className="flex min-h-8 items-center gap-2.5 px-2.5 text-[13.5px] text-[#d4d4d8]">
                  <span className="h-[7px] w-[7px] rounded-full" style={{ background: FATE[f].color }} />
                  <span>{FATE[f].label}</span>
                  <span className="ml-auto font-mono text-[11.5px]" style={{ color: FATE[f].color }}>{td.parts.filter((p) => p.fate === f).length}</span>
                </div>
              ))}
            </>
          ) : (
            <p className="px-2.5 text-[13px] text-muted">Scan a device or open a sample to see its parts here.</p>
          )}
        </section>
        <section className="flex flex-col gap-px">
          <span className="px-2.5 pb-1 pt-1.5 text-[12px] font-medium text-muted">Drop-offs</span>
          <div className="flex min-h-8 items-center px-2.5 text-[13.5px] text-[#d4d4d8]"><span>Places that take electronics</span><span className="ml-auto font-mono text-[11.5px] text-muted">{DROPOFFS.length}</span></div>
          <div className="flex min-h-8 items-center px-2.5 text-[13.5px] text-[#d4d4d8]"><span>Towns covered</span><span className="ml-auto font-mono text-[11.5px] text-muted">3</span></div>
        </section>
        <section className="flex flex-col gap-px">
          <span className="px-2.5 pb-1 pt-1.5 text-[12px] font-medium text-muted">Data</span>
          <p className="px-2.5 text-[13px] leading-snug text-muted">Parts from Gemini, estimated from one photo. Drop-offs from Recycle My Electronics and Halton Region.</p>
        </section>
      </div>

      <div className={`hidden items-center gap-2.5 border-t border-line px-2 pt-2.5 lg:flex ${collapsed ? "lg:mt-auto lg:justify-center lg:px-0" : ""}`}>
        <span className="grid h-[26px] w-[26px] shrink-0 place-items-center rounded-full bg-raise text-[11px] font-semibold text-[#d4d4d8] ring-1 ring-inset ring-line">HR</span>
        <span className={`min-w-0 leading-tight ${hide}`}>
          <strong className="block truncate text-[13.5px] font-medium">Hack the Ridge 2026</strong>
          <small className="block truncate text-[12px] text-muted">Built for Oakville first</small>
        </span>
      </div>
    </nav>
  );
}

export function App() {
  const route = useHash();
  if (!route.startsWith("/app")) return <Landing />;
  const seg = route.split("/")[2];
  const page = seg === "place" ? "place" : seg === "guide" ? "guide" : "scan";
  return (
    <div className="lg:flex lg:min-h-screen">
      <Rail page={page} />
      <main key={page} className="min-w-0 flex-1">
        {page === "scan" ? <Scan /> : page === "guide" ? <Guide /> : <Place />}
      </main>
    </div>
  );
}
