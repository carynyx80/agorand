"use client";
import type { LeaderDto } from "@agorand/shared";
import Link from "next/link";
import { Down, Empty, Loading, Title } from "@/components/ui";
import { useApi } from "@/lib/api";
import { hype, num, short } from "@/lib/format";
export default function L() { const r = useApi<LeaderDto[]>("/leaderboard", 30_000); return <><Title sub="Top traders by volume over the last 30 days.">Leaderboard</Title>{r.error && !r.data ? <Down error={r.error} /> : !r.data ? <Loading /> : !r.data.length ? <Empty>No trades yet.</Empty> : <div className="card overflow-x-auto p-5"><table className="num w-full min-w-[480px] text-sm"><thead><tr className="text-left text-mute">{["#", "Wallet", "Volume", "Trades", "Cashback"].map((h) => <th key={h} className="pb-2">{h}</th>)}</tr></thead><tbody>{r.data.map((x, i) => <tr key={x.address} className="border-t border-line"><td className="py-3 font-black">{i + 1}</td><td><Link className="inline-flex min-h-11 items-center underline" href={`/app/profile/${x.address}`}>{short(x.address)}</Link></td><td>{num(x.volumeHype)} HYPE</td><td>{x.trades}</td><td>{hype(x.cashbackWei)}</td></tr>)}</tbody></table></div>}</>; }
