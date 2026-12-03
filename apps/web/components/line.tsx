"use client";
import { useState } from "react";
import { num } from "@/lib/format";
export function Line({ data, unit }: { data: { t: number; v: number }[]; unit: string }) {
  const [hot, setHot] = useState<number | null>(null);
  if (data.length < 2) return <p className="grid h-40 place-items-center text-sm text-mute">The chart appears after two snapshots, taken every 10 minutes.</p>;
  const lo = Math.min(...data.map((d) => d.v)), hi = Math.max(...data.map((d) => d.v)), pad = (hi - lo) * 0.1 || hi * 0.01 || 1;
  const x = (i: number) => (i / (data.length - 1)) * 100, y = (v: number) => 100 - ((v - lo + pad) / (hi - lo + 2 * pad)) * 100;
  const i = hot ?? data.length - 1, p = data[i];
  return <div><p className="mb-2 text-sm"><b className="num">{num(p?.v, 5)} {unit}</b> <span className="text-mute">{p ? new Date(p.t).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" }) : ""}</span></p>
    <div className="relative h-44" onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHot(Math.max(0, Math.min(data.length - 1, Math.round(((e.clientX - r.left) / r.width) * (data.length - 1))))); }} onPointerLeave={() => setHot(null)}>
      <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-full w-full overflow-visible" role="img" aria-label={`From ${num(data[0]?.v)} to ${num(data[data.length - 1]?.v)} ${unit}`}><polyline points={data.map((d, k) => `${x(k)},${y(d.v)}`).join(" ")} fill="none" stroke="#FF6A00" strokeWidth="2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" /></svg>
      {p && <span className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-deep" style={{ left: `${x(i)}%`, top: `${y(p.v)}%` }} />}</div></div>;
}
