import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import type { Guide } from "./guide";
import type { Teardown } from "./teardown";

/* App state: the last device Gemini (or a sample) took apart, and its disassembly guide. */

export interface State {
  teardown: Teardown | null;
  guide: Guide | null;
}

const INITIAL: State = { teardown: null, guide: null };
const KEY = "recircuit.v2";

function load(): State {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...INITIAL, ...JSON.parse(raw) } : INITIAL;
  } catch {
    return INITIAL;
  }
}

interface Store {
  s: State;
  setTeardown: (t: Teardown | null) => void;
  setGuide: (g: Guide | null) => void;
}

const Ctx = createContext<Store | null>(null);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [s, set] = useState<State>(load);
  useEffect(() => {
    try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* storage unavailable: fine */ }
  }, [s]);
  const store: Store = {
    s,
    setTeardown: (t) => set({ teardown: t, guide: null }), // a new device needs a new guide
    setGuide: (g) => set((x) => ({ ...x, guide: g })),
  };
  return <Ctx.Provider value={store}>{children}</Ctx.Provider>;
}

export function useStore() {
  const c = useContext(Ctx);
  if (!c) throw new Error("useStore outside provider");
  return c;
}
