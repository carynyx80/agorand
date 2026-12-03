"use client";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useState } from "react";
const load = () => import("./cinematic-player");
const Cinematic = dynamic(load, { ssr: false, loading: () => <div className="fixed inset-0 z-[100] bg-ink" /> });
const KEY = "agorand-cinematic";
const Ctx = createContext<() => void>(() => undefined);
export const useEnter = () => useContext(Ctx);
/** Lives in the root layout, so the sequence keeps playing while the app loads underneath it. */
export function CinematicProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [on, setOn] = useState(false);
  useEffect(() => { const t = setTimeout(() => void load(), 4000); return () => clearTimeout(t); }, []);
  const enter = useCallback(() => {
    let seen = false;
    try { seen = sessionStorage.getItem(KEY) === "1"; sessionStorage.setItem(KEY, "1"); } catch { /* private mode */ }
    if (!seen && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) setOn(true);
    router.push("/app/discover");
  }, [router]);
  return <Ctx.Provider value={enter}>{children}{on && <Cinematic done={() => setOn(false)} />}</Ctx.Provider>;
}
