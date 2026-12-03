"use client";
import type { Curve } from "@agorand/shared/fees";
import { useState } from "react";
import { pips } from "@/lib/format";
/** Step chart of the launch fee, one hue, with a hover/focus readout and the same numbers for screen readers. */
export function FeeSteps({ curve, minutesSinceOpen }: { curve: Curve; minutesSinceOpen?: number }) {
  const vals = [...curve.steps, curve.baseFee], max = Math.max(...vals, 1);
  const [hot, setHot] = useState<number | null>(null);
  const label = (i: number) => { const a = (i * curve.stepSeconds) / 60, f = (n: number) => +n.toFixed(1); return i === vals.length - 1 ? `${f(a)}+ min` : `${f(a)}–${f(((i + 1) * curve.stepSeconds) / 60)} min`; };
  const now = minutesSinceOpen === undefined || minutesSinceOpen < 0 ? -1 : Math.min(vals.length - 1, curve.stepSeconds ? Math.floor((minutesSinceOpen * 60) / curve.stepSeconds) : vals.length - 1);
  const shown = hot ?? (now >= 0 ? now : 0);
  return (
    <div>
      <p className="mb-2 text-sm" aria-live="polite"><b className="text-ink">{pips(vals[shown] ?? 0)}</b> <span className="text-mute">at {label(shown)}{shown === now ? " (now)" : ""}</span></p>
      <ul className="flex h-44 items-end gap-[2px] border-b border-mute/40">
        {vals.map((v, i) => <li key={i} className="flex h-full flex-1 items-end"><button type="button" aria-label={`${label(i)}: ${pips(v)}`} onMouseEnter={() => setHot(i)} onMouseLeave={() => setHot(null)} onFocus={() => setHot(i)} onBlur={() => setHot(null)} className="flex h-full w-full items-end"><span className={`block w-full rounded-t ${i === shown ? "bg-deep" : "bg-brand"}`} style={{ height: `${Math.max(2, (v / max) * 100)}%` }} /></button></li>)}
      </ul>
      <div className="mt-1 flex justify-between text-xs text-mute"><span>Open</span><span>{label(vals.length - 1)}</span></div>
    </div>
  );
}
