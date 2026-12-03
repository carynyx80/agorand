"use client";
import dynamic from "next/dynamic";
import Image from "next/image";
import { useEffect, useState } from "react";
const Orb = dynamic(() => import("./orb"), { ssr: false });
/** Static token first (no layout shift). The 3D scene loads when idle on desktop, or on first touch on phones. */
export function HeroOrb() {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const go = () => setOn(true);
    if (matchMedia("(pointer: fine)").matches) { const t = setTimeout(go, 900); return () => clearTimeout(t); }
    addEventListener("touchstart", go, { once: true, passive: true });
    return () => removeEventListener("touchstart", go);
  }, []);
  return (
    <div className="relative mx-auto aspect-square w-full max-w-[min(86vw,560px)]">
      <div className="absolute inset-[12%] rounded-full bg-brand/30 blur-3xl" />
      {on ? <div className="absolute inset-0"><Orb /></div> : <div className="absolute inset-[14%] grid place-items-center rounded-full border-[14px] border-brand bg-white shadow-2xl shadow-brand/30" style={{ animation: "float 6s ease-in-out infinite" }}><Image src="/logo.png" alt="" width={300} height={300} priority className="w-[78%]" /></div>}
    </div>
  );
}
