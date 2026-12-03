"use client";
import type { Candle } from "@agorand/shared";
import { CandlestickSeries, createChart, HistogramSeries, type IChartApi, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";
import { useEffect, useRef } from "react";
import { num } from "@/lib/format";
/** Orange body = up, ink body = down. The pair differs in lightness, so it reads without color vision. */
export default function Chart({ data }: { data: Candle[] }) {
  const el = useRef<HTMLDivElement>(null), ref = useRef<{ c: IChartApi; s: ISeriesApi<"Candlestick">; v: ISeriesApi<"Histogram"> } | null>(null), fitted = useRef(0);
  useEffect(() => {
    if (!el.current) return;
    const c = createChart(el.current, { autoSize: true, layout: { background: { color: "transparent" }, textColor: "#6a5f57", fontFamily: getComputedStyle(el.current).fontFamily }, grid: { vertLines: { visible: false }, horzLines: { color: "#f0dfd0" } }, rightPriceScale: { borderVisible: false }, timeScale: { borderVisible: false, timeVisible: true }, localization: { priceFormatter: (p: number) => num(p) } });
    const s = c.addSeries(CandlestickSeries, { upColor: "#FF6A00", downColor: "#2b2522", borderVisible: false, wickUpColor: "#FF6A00", wickDownColor: "#2b2522", priceFormat: { type: "custom", minMove: 1e-14, formatter: (p: number) => num(p) } });
    const v = c.addSeries(HistogramSeries, { color: "#f3cfae", priceScaleId: "v", priceFormat: { type: "volume" }, lastValueVisible: false, priceLineVisible: false });
    c.priceScale("v").applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
    ref.current = { c, s, v };
    fitted.current = 0;
    return () => { ref.current = null; c.remove(); };
  }, []);
  useEffect(() => {
    const r = ref.current;
    if (!r) return;
    r.s.setData(data.map((d) => ({ time: d.t as UTCTimestamp, open: d.o, high: d.h, low: d.l, close: d.c })));
    r.v.setData(data.map((d) => ({ time: d.t as UTCTimestamp, value: d.v })));
    const step = data.length > 1 ? (data[1]?.t ?? 0) - (data[0]?.t ?? 0) : 0;
    if (data.length && fitted.current !== step) { r.c.timeScale().fitContent(); fitted.current = step; }
  }, [data]);
  return <div ref={el} className="h-[320px] w-full sm:h-[400px]" />;
}
