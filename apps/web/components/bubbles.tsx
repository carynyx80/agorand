"use client";
import type { HolderDto } from "@agorand/shared";
import { useMemo, useState } from "react";
import { short } from "@/lib/format";
/** Circle area = share of supply. Wallets only; the pool is left out so the rest is readable. */
export function Bubbles({ holders }: { holders: HolderDto[] }) {
  const [hot, setHot] = useState<string | null>(null);
  const list = useMemo(() => holders.filter((h) => h.label !== "Liquidity pool").slice(0, 30), [holders]);
  const placed = useMemo(() => {
    const sum = list.reduce((a, h) => a + h.pct, 0) || 1, out: { h: HolderDto; x: number; y: number; r: number }[] = [];
    for (const h of list) {
      const r = Math.max(3, Math.sqrt(h.pct / sum) * 38);
      for (let k = 0; k < 4000; k++) { const a = k * 0.35, d = k * 0.045, x = 100 + Math.cos(a) * d * 1.5, y = 60 + Math.sin(a) * d; if (out.every((o) => Math.hypot(o.x - x, o.y - y) > o.r + r + 1)) { out.push({ h, x, y, r }); break; } }
    }
    return out;
  }, [list]);
  if (!list.length) return <p className="py-10 text-center text-sm text-mute">No wallets hold this token yet.</p>;
  const x0 = Math.min(...placed.map((p) => p.x - p.r)) - 2, x1 = Math.max(...placed.map((p) => p.x + p.r)) + 2, y0 = Math.min(...placed.map((p) => p.y - p.r)) - 2, y1 = Math.max(...placed.map((p) => p.y + p.r)) + 2;
  const sel = list.find((h) => h.address === hot) ?? list[0];
  return <div><p className="mb-2 text-sm"><b className="num">{sel?.pct.toFixed(2)}%</b> <span className="text-mute">{sel ? (sel.label ?? short(sel.address)) : ""}</span></p><svg viewBox={`${x0} ${y0} ${x1 - x0} ${y1 - y0}`} className="max-h-80 w-full" role="img" aria-label="Bubble map of top wallets. The holders list has the same numbers.">{placed.map((p) => <circle key={p.h.address} cx={p.x} cy={p.y} r={p.r} fill={p.h.address === sel?.address ? "#E85500" : p.h.label === "Creator" ? "#2b2522" : "#FF9A52"} onPointerEnter={() => setHot(p.h.address)} onClick={() => setHot(p.h.address)} />)}</svg><p className="mt-2 text-xs text-mute">Bigger circle, bigger share. Dark circle is the creator.</p></div>;
}
