import { useEffect, useState } from "react";
import { Button, Logo, Trace } from "./components/ui";
import { Guide } from "./pages/Guide";
import { Landing } from "./pages/Landing";
import { Place } from "./pages/Place";
import { Scan } from "./pages/Scan";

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

export function App() {
  const route = useHash();
  if (!route.startsWith("/app")) return <Landing />;
  const seg = route.split("/")[2];
  const page = seg === "place" ? "place" : seg === "guide" ? "guide" : "scan";
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-[900] border-b border-text/[0.06] bg-shell/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between gap-4 px-6">
          <Logo />
          <Trace active={page} />
          <Button size="sm" variant={page === "scan" ? "secondary" : "primary"} href={page === "scan" ? "#/app/place" : "#/app/scan"}>
            {page === "scan" ? "Drop-off map" : "Scan a device"}
          </Button>
        </div>
      </header>
      <main key={page} className="mx-auto max-w-[1280px] px-6 py-10">
        {page === "scan" ? <Scan /> : page === "guide" ? <Guide /> : <Place />}
      </main>
    </div>
  );
}
