"use client";
import type { Candle, HolderDto, TokenDetail, TradeDto } from "@agorand/shared";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Bubbles } from "@/components/bubbles";
import { FeeSteps } from "@/components/fee-steps";
import { TradePanel } from "@/components/trade";
import { Down, Loading, Proof, Split, Stat, Tabs, TokenImg } from "@/components/ui";
import { useApi, useNow, useStatus } from "@/lib/api";
import { ago, fromWei, hype, num, pips, short } from "@/lib/format";
const ChartLib = dynamic(() => import("@/components/chart"), { ssr: false, loading: () => <div className="skeleton h-[320px] sm:h-[400px]" /> });
/** On phones the chart sits far down the page, so its library loads when it comes near the screen. */
function Chart({ data }: { data: Candle[] }) {
  const el = useRef<HTMLDivElement>(null), [near, setNear] = useState(false);
  useEffect(() => {
    if (!el.current) return;
    const o = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) { setNear(true); o.disconnect(); } }, { rootMargin: "200px" });
    o.observe(el.current);
    return () => o.disconnect();
  }, []);
  return <div ref={el}>{near ? <ChartLib data={data} /> : <div className="skeleton h-[320px] sm:h-[400px]" />}</div>;
}
export function TokenView({ address, initial }: { address: string; initial?: TokenDetail }) {
  const base = `/tokens/${address}`, now = useNow(), { data: s } = useStatus();
  const [tf, setTf] = useState<"60" | "300" | "3600" | "86400">("60"), [tab, setTab] = useState<"trades" | "holders" | "bubbles">("trades");
  const t = useApi<TokenDetail>(base, 10_000, initial), c = useApi<Candle[]>(`${base}/candles?tf=${tf}`, 10_000), tr = useApi<TradeDto[]>(`${base}/trades`, 15_000), h = useApi<HolderDto[]>(`${base}/holders`, 20_000);
  if (t.error && !t.data) return <Down error={t.error} retry={() => void t.refetch()} />;
  if (!t.data) return <Loading rows={4} />;
  const d = t.data;
  return <>
    <div className="mb-5 flex flex-wrap items-center gap-4"><TokenImg src={d.imageUrl} size={72} alt={`${d.name} logo`} /><div className="min-w-0 flex-1"><h1 className="break-words text-2xl font-black sm:text-4xl">{d.name} <span className="text-mute">${d.symbol}</span></h1><p className="flex flex-wrap items-center gap-x-4 text-sm text-mute"><span>by <Link className="inline-flex min-h-11 items-center underline" href={`/app/profile/${d.creator}`}>{short(d.creator)}</Link></span>{([["X", d.x], ["Telegram", d.telegram], ["Website", d.website]] as const).map(([n, u]) => u && <a key={n} className="inline-flex min-h-11 items-center underline" href={u} target="_blank" rel="noreferrer nofollow">{n}</a>)}</p></div>
      <span className="chip bg-lime py-2 text-ink max-sm:w-full max-sm:justify-center">{d.locker && s?.explorer && d.positionId ? <Proof status={s} kind="address" id={d.locker}>Liquidity locked forever (LP #{d.positionId})</Proof> : "Liquidity locked forever"}</span></div>
    {d.flagged && <p role="alert" className="mb-4 rounded-2xl bg-[#ffe3d1] px-4 py-3 text-sm"><b>⚠ Flagged.</b> This token was launched outside the Agorand form or flagged by the team. Check it carefully.</p>}
    <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label="Price" value={`${num(d.priceHype)} HYPE`} note={s?.hypeUsd ? `$${num(d.priceHype * s.hypeUsd)}` : s ? "USD price unavailable" : "\u00a0"} /><Stat label="Market cap" value={`${num(d.mcapHype)} HYPE`} note={d.change24h === null ? undefined : `${d.change24h >= 0 ? "▲" : "▼"} ${Math.abs(d.change24h).toFixed(1)}% in 24h`} /><Stat label="Liquidity" value={`${num(d.liquidityHype)} HYPE`} note={`${num(d.volume24h)} HYPE volume in 24h`} /><Stat label="Sniper tax collected" value={hype(d.sniperTaxWei)} note={`${(d.sniperShare * 100).toFixed(1)}% of buy volume paid it`} /></div>
    <div className="grid items-start gap-5 lg:grid-cols-[1fr_360px]"><div className="order-2 min-w-0 space-y-5 lg:order-1">
      <section className="card p-4"><div className="mb-3 flex flex-wrap items-center justify-between gap-2"><Tabs items={[["60", "1m"], ["300", "5m"], ["3600", "1h"], ["86400", "1d"]] as const} value={tf} set={setTf} /><p className="flex gap-3 text-xs text-mute"><span><i className="mr-1 inline-block size-2.5 rounded-sm bg-brand" />Up</span><span><i className="mr-1 inline-block size-2.5 rounded-sm bg-[#2b2522]" />Down</span></p></div>{c.error && !c.data ? <Down error={c.error} /> : c.data?.length === 0 ? <p className="grid h-[320px] place-items-center text-mute sm:h-[400px]">No trades yet.</p> : c.data ? <Chart data={c.data} /> : <div className="skeleton h-[320px] sm:h-[400px]" />}</section>
      <section className="card p-4 sm:p-5"><div className="mb-4"><Tabs items={[["trades", "Trades"], ["holders", `Holders (${d.holders})`], ["bubbles", "Bubble map"]] as const} value={tab} set={setTab} /></div>
        {tab === "trades" ? (tr.error && !tr.data ? <Down error={tr.error} /> : !tr.data?.length ? <p className="py-10 text-center text-sm text-mute">No trades yet.</p> : <div className="overflow-x-auto"><table className="num w-full min-w-[520px] text-sm"><thead><tr className="text-left text-xs text-mute">{["Side", "HYPE", "Tokens", "Fee", "Wallet", "Age"].map((x) => <th key={x} className="pb-2 font-semibold">{x}</th>)}</tr></thead><tbody>{tr.data.map((x) => <tr key={x.id} className="border-t border-line"><td className="py-2.5 font-bold">{x.isBuy ? "▲ Buy" : "▼ Sell"}</td><td>{num(fromWei(x.hypeWei))}</td><td>{num(fromWei(x.tokenWei))}</td><td>{pips(x.feePips)}</td><td><Link className="underline" href={`/app/profile/${x.trader}`}>{short(x.trader)}</Link></td><td><Proof status={s} kind="tx" id={x.txHash}>{now ? ago(x.ts, now) : ""}</Proof></td></tr>)}</tbody></table></div>)
          : h.error && !h.data ? <Down error={h.error} /> : tab === "bubbles" ? <Bubbles holders={h.data ?? []} /> : <ol className="divide-y divide-line text-sm">{(h.data ?? []).map((x, i) => <li key={x.address} className="flex min-h-11 items-center justify-between gap-3"><span className="truncate"><span className="num mr-2 text-mute">{i + 1}</span>{x.label ?? short(x.address)}</span><b className="num">{x.pct.toFixed(2)}%</b></li>)}</ol>}</section>
      {d.description && <section className="card whitespace-pre-line break-words p-5 text-sm text-mute">{d.description}</section>}</div>
      <div className="order-1 space-y-5 lg:order-2"><TradePanel t={d} /><section className="card p-5"><h2 className="font-black">Smart fee</h2><p className="mb-4 text-sm text-mute">Launch schedule, fixed when the pool opened</p><FeeSteps curve={d.curve} minutesSinceOpen={now ? (now - d.openAt) / 60_000 : undefined} /><div className="mt-4"><Split rows={[["Launch part", pips(d.fee.buy.launchFee)], ["Volatility part", pips(d.fee.buy.volFee)], ["Drift part, buy / sell", `${pips(d.fee.buy.lpFee)} / ${pips(d.fee.sell.lpFee)}`], ["Reference price", d.refStale ? "No fresh reference" : `${num(d.refPriceHype)} HYPE`]]} /></div></section>
        <section className="card p-5"><h2 className="mb-3 font-black">On chain</h2><Split rows={[["Token", <Proof key="a" status={s} kind="token" id={d.address}>{short(d.address)}</Proof>], ["Launch tx", d.txHash ? <Proof key="b" status={s} kind="tx" id={d.txHash}>{short(d.txHash)}</Proof> : "–"], ["LP position", d.positionId ?? "–"], ["Supply", "1B, fixed"]]} /></section></div></div></>;
}
