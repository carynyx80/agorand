"use client";
import { motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { PIECES } from "./logo";
const LINES = ["Connecting to Elysium 99901…", "Arming sniper shield…", "Locking liquidity…", "Syncing Hyperliquid prices…", "Market open."];
const TOTAL = 5200, SHATTER = 4400;
export default function Cinematic({ done }: { done: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [ms, setMs] = useState(0);
  const finish = useRef(done);
  useEffect(() => { finish.current = done; }, [done]);
  useEffect(() => {
    const el = canvas.current, g = el?.getContext("2d");
    if (!el || !g) { finish.current(); return; }
    const dpr = Math.min(devicePixelRatio, 1.5), W = innerWidth, H = innerHeight, size = Math.min(W * 0.72, H * 0.46, 460);
    el.width = W * dpr; el.height = H * dpr; g.scale(dpr, dpr);
    // Sample points inside the logo, so the storm settles into its exact shape.
    const off = document.createElement("canvas"); off.width = off.height = 160;
    const o = off.getContext("2d", { willReadFrequently: true });
    const pts: [number, number, boolean][] = [];
    if (o) {
      o.scale(160 / 740, 160 / 740); o.translate(-142, -136);
      for (const p of PIECES) o.fill(new Path2D(p));
      o.beginPath(); o.arc(756, 427, 29, 0, 7); o.fill();
      const d = o.getImageData(0, 0, 160, 160).data;
      for (let y = 0; y < 160; y++) for (let x = 0; x < 160; x++) if ((d[(y * 160 + x) * 4 + 3] ?? 0) > 120) pts.push([x / 160 - 0.5, y / 160 - 0.5, x > 124 && y < 72]);
    }
    const n = W < 700 ? 700 : 1500, cx = W / 2, cy = H * 0.42;
    const ps = Array.from({ length: n }, (_, i) => { const t = pts[(i * 7919) % Math.max(1, pts.length)] ?? [0, 0, false]; const a = Math.random() * 6.28, r = Math.max(W, H) * (0.4 + Math.random() * 0.6); return { a, r, tx: cx + t[0] * size, ty: cy + t[1] * size, lime: t[2], s: 1 + Math.random() * 1.8, d: Math.random() * 0.25, deep: Math.random() > 0.6 }; });
    const t0 = performance.now();
    let raf = 0, shown = -1;
    const frame = (now: number) => {
      const t = now - t0;
      if (t >= TOTAL) { finish.current(); return; }
      const step = Math.floor(t / 60);
      if (step !== shown) { shown = step; setMs(t); }
      g.clearRect(0, 0, W, H);
      if (t < SHATTER) for (const p of ps) {
        const k = Math.min(1, Math.max(0, t / 2100 - p.d)), e = 1 - (1 - k) ** 4, ang = p.a + (1 - e) * 5 + t / 2600 * (1 - e);
        const x = (cx + Math.cos(ang) * p.r) * (1 - e) + p.tx * e, y = (cy + Math.sin(ang) * p.r * 0.8) * (1 - e) + p.ty * e;
        g.fillStyle = p.lime ? "#C6F432" : p.deep ? "#E85500" : "#FF6A00";
        g.fillRect(x, y, p.s, p.s);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { cancelAnimationFrame(raf); document.body.style.overflow = prev; };
  }, []);
  const solid = ms > 1900, shatter = ms >= SHATTER;
  const chars = Math.max(0, Math.floor((ms - 700) / 27));
  let left = chars;
  return (
    <motion.div role="dialog" aria-label="Opening Agorand" data-testid="cinematic" className="fixed inset-0 z-[100] overflow-hidden">
      <motion.div className="absolute inset-0 bg-ink" animate={{ opacity: shatter ? 0 : 1 }} transition={{ duration: 0.6 }} />
      <canvas ref={canvas} className="absolute inset-0 h-full w-full" />
      <svg viewBox="142 136 740 740" className="absolute left-1/2 top-[42%] -translate-x-1/2 -translate-y-1/2 overflow-visible" style={{ width: "min(72vw,46vh,460px)" }} aria-hidden>
        <defs><linearGradient id="cg" x2="1" y2="1"><stop stopColor="#FF8A1F" /><stop offset="1" stopColor="#F04A00" /></linearGradient></defs>
        {PIECES.map((d, i) => <motion.path key={d} d={d} fill="url(#cg)" initial={{ opacity: 0 }} animate={shatter ? { opacity: 0, x: [0, -900, 900, 120][i], y: [-800, -60, -60, 900][i], rotate: [20, -50, 50, 30][i], scale: 2.2 } : { opacity: solid ? 1 : 0 }} transition={{ duration: shatter ? 0.75 : 0.5, ease: shatter ? [0.5, 0, 0.9, 0.4] : "easeOut" }} />)}
        <motion.circle cx={756} cy={427} r={29} fill="#C6F432" initial={{ opacity: 0 }} animate={shatter ? { scale: 60, opacity: 0 } : { opacity: solid ? 1 : 0 }} transition={{ duration: 0.7 }} />
      </svg>
      {ms > 2500 && !shatter && <motion.div className="absolute inset-x-0 h-1 bg-lime shadow-[0_0_40px_12px_rgba(198,244,50,.5)]" initial={{ top: "-2%" }} animate={{ top: "102%" }} transition={{ duration: 1.5, ease: "easeInOut" }} />}
      {!shatter && <div className="absolute inset-x-0 bottom-[12vh] mx-auto h-36 w-fit min-w-[19rem] px-4 font-mono text-sm leading-7 text-white/85">
        {LINES.map((l, i) => { const take = l.slice(0, Math.max(0, left)); left -= l.length; return take ? <div key={l} className={i === 4 ? "font-bold text-lime" : ""}><span className="text-brand">› </span>{take}</div> : null; })}
      </div>}
      <button autoFocus onClick={done} className="btn absolute right-4 top-4 border border-white/25 bg-white/10 text-white backdrop-blur">Skip</button>
    </motion.div>
  );
}
