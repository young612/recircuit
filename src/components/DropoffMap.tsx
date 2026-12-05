import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { CHECKED_ON, DROP_KIND, DROPOFFS, type DropKind } from "../data";

/*
  2D map of real electronics drop-off points (see DROPOFFS in data.ts for sources).
  Click a pin or a row to see the address, hours, what it takes, directions and the source.
*/

const KINDS: DropKind[] = ["municipal", "retail", "donate"];
const TOWNS = ["All", "Oakville", "Burlington", "Milton"] as const;
const OAKVILLE: L.LatLngTuple = [43.455, -79.74];

const directions = (address: string) => `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address)}`;

/* `full`: Plume's twin layout, a full-height map stage with the list docked on the right and an optional glass overlay. */
export function DropoffMap({ height = 620, full, overlay }: { height?: number; full?: boolean; overlay?: ReactNode }) {
  const [kinds, setKinds] = useState<Record<DropKind, boolean>>({ municipal: true, retail: true, donate: true });
  const [town, setTown] = useState<(typeof TOWNS)[number]>("All");
  const [sel, setSel] = useState<string | null>(null);
  const mapEl = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const markers = useRef<Record<string, L.Marker>>({});
  const listRefs = useRef<Record<string, HTMLLIElement | null>>({});

  const visible = useMemo(() => DROPOFFS.filter((d) => kinds[d.kind] && (town === "All" || d.town === town)), [kinds, town]);
  const site = DROPOFFS.find((d) => d.id === sel) ?? null;

  useEffect(() => {
    const m = L.map(mapEl.current!, { center: OAKVILLE, zoom: 11, zoomSnap: 0.5, scrollWheelZoom: true, zoomControl: false });
    L.control.zoom({ position: full ? "bottomleft" : "topleft" }).addTo(m);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19, className: "dark-tiles",
    }).addTo(m);
    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, []);

  // pins
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    Object.values(markers.current).forEach((mk) => mk.remove());
    markers.current = {};
    for (const d of visible) {
      const icon = L.divIcon({
        className: "",
        html: `<div class="drop-pin" data-on="${d.id === sel}" style="--c:${DROP_KIND[d.kind].color}"><span></span></div>`,
        iconSize: [28, 28], iconAnchor: [14, 14],
      });
      const mk = L.marker([d.lat, d.lng], { icon, title: d.name, riseOnHover: true, zIndexOffset: d.id === sel ? 1000 : 0 }).addTo(m);
      mk.on("click", () => setSel(d.id));
      markers.current[d.id] = mk;
    }
    if (!sel && visible.length) m.fitBounds(L.latLngBounds(visible.map((d) => [d.lat, d.lng] as L.LatLngTuple)), { padding: [40, 40], maxZoom: 13 });
  }, [visible, sel]);

  // fly to the selected place and keep its row in view
  useEffect(() => {
    if (!site || !map.current) return;
    map.current.flyTo([site.lat, site.lng], Math.max(map.current.getZoom(), 14), { duration: 0.7 });
    listRefs.current[site.id]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [site]);

  // leaflet measures its box once; tell it when the layout around it changes size
  useEffect(() => {
    const m = map.current, el = mapEl.current;
    if (!m || !el) return;
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return (
    <div className={full ? "grid grid-cols-[minmax(0,1fr)] lg:h-screen lg:grid-cols-[minmax(0,1fr)_420px]" : "grid grid-cols-[minmax(0,1fr)] overflow-hidden rounded-[22px] border border-line bg-shell lg:grid-cols-[minmax(0,1fr)_380px]"}
      style={full ? undefined : { minHeight: height }}>
      <div className={`relative ${full ? "h-[70vh] lg:h-auto" : "min-h-[420px]"}`}>
        <div ref={mapEl} className="absolute inset-0" />
        {overlay && <div className="pointer-events-none absolute left-[18px] top-[18px] z-[500] max-w-[calc(100%-36px)] [&>*]:pointer-events-auto">{overlay}</div>}
        {/* selected place card over the map */}
        {site && (
          <div key={site.id} className={`glass rise absolute bottom-[18px] left-[18px] right-[18px] z-[500] max-w-md p-5 ${full ? "md:left-auto" : "md:right-auto"}`}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="pill" style={{ color: DROP_KIND[site.kind].color, background: `color-mix(in srgb, ${DROP_KIND[site.kind].color} 14%, transparent)` }}>{DROP_KIND[site.kind].label}</span>
                <h3 className="mt-2 text-[22px] font-semibold leading-tight tracking-[-0.025em]">{site.name}</h3>
              </div>
              <button type="button" onClick={() => setSel(null)} aria-label="Close" className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-raise text-muted hover:bg-line hover:text-text"><svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"><path d="M4 4l8 8M12 4l-8 8" /></svg></button>
            </div>
            <p className="mt-1 text-[14px] text-[#d4d4d8]">{site.address}</p>
            <dl className="mt-3 space-y-1.5 text-[13px] leading-relaxed">
              <div><dt className="inline text-muted">Hours · </dt><dd className="inline text-[#d4d4d8]">{site.hours}</dd></div>
              <div><dt className="inline text-muted">Takes · </dt><dd className="inline text-[#d4d4d8]">{site.accepts}</dd></div>
              {site.note && <div><dt className="inline text-muted">Note · </dt><dd className="inline text-warn">{site.note}</dd></div>}
              {site.phone && <div><dt className="inline text-muted">Phone · </dt><dd className="inline font-mono text-[12px] text-[#d4d4d8]">{site.phone}</dd></div>}
            </dl>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <a href={directions(site.address)} target="_blank" rel="noreferrer" className="group inline-flex h-10 items-center gap-3 rounded-full bg-ink pl-4 pr-1 text-[14px] font-medium text-shell hover:bg-[#cfcfcf]">
                Directions <span className="grid h-8 w-8 place-items-center rounded-full bg-shell text-text"><svg viewBox="0 0 16 16" className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 8h9M8.5 4.5 12 8l-3.5 3.5" /></svg></span>
              </a>
              <a href={site.source} target="_blank" rel="noreferrer" className="inline-flex h-10 items-center rounded-full bg-raise px-4 text-[13px] text-[#d4d4d8] hover:bg-line hover:text-text">Source: {site.sourceName}</a>
            </div>
          </div>
        )}
      </div>

      <aside className={`flex min-h-0 flex-col border-t border-line bg-shell lg:border-l lg:border-t-0 ${full ? "lg:h-screen" : "max-h-[720px]"}`}>
        {full && (
          <header className="flex items-center justify-between gap-3 px-5 pt-4">
            <h2 className="text-[15px] font-semibold">Drop-offs</h2>
            <span className="pill bg-raise text-muted">{visible.length} shown</span>
          </header>
        )}
        <div className="space-y-2.5 px-4 py-3.5">
          <div className="flex w-full items-center gap-1 rounded-full bg-raise p-1">
            {TOWNS.map((t) => (
              <button key={t} type="button" onClick={() => { setTown(t); setSel(null); }} aria-pressed={town === t}
                className={`flex-1 rounded-full py-1.5 text-[13px] font-medium transition-colors ${town === t ? "bg-shell text-text shadow-[0_1px_3px_rgb(0_0_0/.3)]" : "text-muted hover:text-text"}`}>{t}</button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {KINDS.map((k) => {
              const n = DROPOFFS.filter((d) => d.kind === k && (town === "All" || d.town === town)).length;
              return (
                <button key={k} type="button" aria-pressed={kinds[k]} onClick={() => { setKinds({ ...kinds, [k]: !kinds[k] }); setSel(null); }}
                  className={`flex h-[30px] items-center gap-2 rounded-full px-3 text-[12.5px] transition-colors ${kinds[k] ? "bg-raise text-text" : "text-muted line-through decoration-muted/50 hover:text-text"}`}>
                  <span className="h-2 w-2 rounded-full" style={{ background: DROP_KIND[k].color, opacity: kinds[k] ? 1 : 0.35 }} />
                  {DROP_KIND[k].label}
                  <span className="font-mono text-muted">{n}</span>
                </button>
              );
            })}
          </div>
        </div>
        <ul className="thin-scroll flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2 pb-2">
          {visible.map((d) => {
            const on = d.id === sel;
            return (
              <li key={d.id} ref={(el) => (listRefs.current[d.id] = el)}>
                <button type="button" onClick={() => setSel(on ? null : d.id)} className={`flex w-full items-start gap-3 rounded-[14px] p-3 text-left transition-colors ${on ? "bg-raise" : "hover:bg-raise"}`}>
                  <span className="mt-[7px] h-2 w-2 shrink-0 rounded-full" style={{ background: DROP_KIND[d.kind].color, boxShadow: on ? `0 0 10px ${DROP_KIND[d.kind].color}` : undefined }} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2 text-[14px]">
                      <span className="truncate">{d.name}</span>
                      <span className="shrink-0 text-[11.5px] text-muted">{d.town}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-[12.5px] text-muted">{d.address}</span>
                  </span>
                </button>
              </li>
            );
          })}
          {visible.length === 0 && <li className="p-6 text-[13px] text-muted">No drop-offs match these filters.</li>}
        </ul>
        <div className="space-y-1.5 border-t border-line px-5 py-3 text-[12px] leading-relaxed text-muted">
          <p>Checked {CHECKED_ON} against Recycle My Electronics and Halton Region. Confirm hours and accepted items before you go.</p>
          <p>
            Halton also runs <a className="text-[#d4d4d8] underline decoration-line underline-offset-2 hover:text-text" href="https://www.halton.ca/for-residents/recycling-waste/recycling-waste-events-and-resources" target="_blank" rel="noreferrer">Special Waste Drop-off Days</a>. Full finder: <a className="text-[#d4d4d8] underline decoration-line underline-offset-2 hover:text-text" href="https://recyclemyelectronics.ca/on/drop-off-locations" target="_blank" rel="noreferrer">recyclemyelectronics.ca</a>.
          </p>
        </div>
      </aside>
    </div>
  );
}
