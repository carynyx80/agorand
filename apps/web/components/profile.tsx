"use client";
import type { ProfileDto, StreamDto } from "@agorand/shared";
import Link from "next/link";
import { useApi, useStatus } from "@/lib/api";
import { fromWei, hype, num } from "@/lib/format";
import { TokenCard } from "./token-card";
import { Down, Empty, Loading, Proof, Stat, TokenImg } from "./ui";
const S = ({ t, list }: { t: string; list: StreamDto[] }) => <section><h2 className="mb-3 text-xl font-black">{t}</h2>{list.length ? <ul className="card divide-y divide-line px-5 text-sm">{list.map((x) => <li key={x.id} className="flex min-h-14 items-center justify-between"><span><b>${x.symbol}</b> {x.days} days</span><span className="num">{x.status === "SOLD" ? `earned ${hype(x.earnedWei)}` : x.status.toLowerCase()}</span></li>)}</ul> : <p className="text-sm text-mute">None</p>}</section>;
export function Profile({ address }: { address: string }) {
  const r = useApi<ProfileDto>(`/profile/${address}`, 10_000), { data: s } = useStatus();
  if (r.error && !r.data) return <Down error={r.error} />;
  if (!r.data) return <Loading />;
  const d = r.data;
  return <div className="space-y-8"><div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Stat label="Volume traded" value={`${num(d.volumeHype)} HYPE`} note={`${d.trades} trades`} /><Stat label="Cashback earned" value={hype(d.cashbackEarnedWei)} /><Stat label="Index shares" value={num(fromWei(d.sharesWei))} /><Stat label="Tokens created" value={d.created.length} /></div>
    <section><h2 className="mb-3 text-xl font-black">Holdings</h2>{d.holdings.length ? <ul className="card divide-y divide-line px-5">{d.holdings.map((h) => <li key={h.token.id}><Link href={`/app/token/${h.token.address}`} className="flex min-h-16 items-center gap-3"><TokenImg src={h.token.imageUrl} size={40} /><b className="flex-1">${h.token.symbol}</b><span className="num text-right text-sm">{num(fromWei(h.amountWei))}<span className="block text-mute">{num(h.valueHype)} HYPE at spot</span></span></Link></li>)}</ul> : <Empty>No Agorand tokens in this wallet.</Empty>}</section>
    <section><h2 className="mb-3 text-xl font-black">Created</h2>{d.created.length ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{d.created.map((t) => <TokenCard key={t.id} t={t} />)}</div> : <p className="text-sm text-mute">None</p>}</section>
    <div className="grid gap-6 md:grid-cols-2"><S t="Fee streams owned" list={d.streamsOwned} /><S t="Fee streams listed or sold" list={d.streamsSold} /></div>
    {d.payouts.length > 0 && <section><h2 className="mb-3 text-xl font-black">Payouts (only you see this)</h2><ul className="card divide-y divide-line px-5 text-sm">{d.payouts.map((p) => <li key={p.id} className="flex min-h-14 items-center justify-between gap-3"><span>{p.kind.replace("_", " ")}<span className="block text-mute">{new Date(p.ts).toLocaleString("en-US")}</span></span><span className="num text-right">{p.asset === "HYPE" ? hype(p.amountWei) : `${num(fromWei(p.amountWei))} tokens`}<span className="block text-mute">{p.txHash ? <Proof status={s} kind="tx" id={p.txHash}>{p.status.toLowerCase()}</Proof> : p.status.toLowerCase()}</span></span></li>)}</ul></section>}</div>;
}
