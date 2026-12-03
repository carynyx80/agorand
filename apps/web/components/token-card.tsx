"use client";
import type { TokenDto } from "@agorand/shared";
import Link from "next/link";
import { useNow } from "@/lib/api";
import { ago, hype, left, num } from "@/lib/format";
import { TokenImg } from "./ui";
export function TokenCard({ t }: { t: TokenDto }) {
  const now = useNow(5000);
  return <Link href={`/app/token/${t.address}`} className="card group block p-4 transition hover:-translate-y-0.5 hover:border-brand">
    <div className="flex items-center gap-3"><TokenImg src={t.imageUrl} size={56} /><div className="min-w-0 flex-1"><p className="truncate font-black">{t.name}</p><p className="text-sm text-mute">${t.symbol}{now > 0 && ` · ${ago(t.launchedAt, now)} ago`}</p></div>
      <div className="text-right"><p className="num font-bold">{num(t.mcapHype)} HYPE</p><p className="text-xs text-mute">market cap</p></div></div>
    <dl className="num mt-4 grid grid-cols-3 gap-2 text-sm">{([["Volume 24h", num(t.volume24h)], ["Liquidity", num(t.liquidityHype)], ["Holders", String(t.holders)]] as const).map(([k, v]) => <div key={k}><dt className="text-xs text-mute">{k}</dt><dd className="font-bold">{v}</dd></div>)}</dl>
    <div className="mt-3 flex flex-wrap gap-1.5"><span className="chip bg-lime text-ink">Locked forever</span><span className="chip">Sniper tax {hype(t.sniperTaxWei)}</span>{t.change24h !== null && <span className="chip num">{t.change24h >= 0 ? "▲" : "▼"} {Math.abs(t.change24h).toFixed(1)}%</span>}{now > 0 && t.openAt > now && <span className="chip bg-ink text-white">Opens in {left(t.openAt, now)}</span>}{t.flagged && <span className="chip bg-[#ffe3d1] text-ink">⚠ Flagged</span>}</div>
  </Link>;
}
