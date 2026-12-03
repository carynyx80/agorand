"use client";
import type { TokenDto } from "@agorand/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";
import { TokenCard } from "@/components/token-card";
import { Down, Empty, Loading, Tabs, Title } from "@/components/ui";
import { api } from "@/lib/api";
const SORTS = [["trending", "Trending"], ["new", "New"], ["volume", "Top Volume"], ["safe", "Sniper-Proof"]] as const;
export default function Discover() {
  const [sort, setSort] = useState<(typeof SORTS)[number][0]>("trending"), [q, setQ] = useState(""), [dq, setDq] = useState(""), [liq, setLiq] = useState("0");
  useEffect(() => { const t = setTimeout(() => setDq(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const path = `/tokens?sort=${sort}&q=${encodeURIComponent(dq)}&minLiq=${liq}`;
  const r = useQuery({ queryKey: [path], queryFn: () => api<TokenDto[]>(path), placeholderData: keepPreviousData, refetchInterval: 20_000 });
  return <><Title sub="Every launch on Agorand, updated live." right={<Link className="btn-brand" href="/app/launch">Launch a token</Link>}>Discover</Title>
    <div className="mb-5 flex flex-wrap gap-3"><Tabs items={SORTS} value={sort} set={setSort} /><input aria-label="Search tokens" className="field min-w-0 flex-1 sm:max-w-xs" placeholder="Name, ticker or address" value={q} onChange={(e) => setQ(e.target.value)} /><select aria-label="Minimum liquidity" className="field w-auto" value={liq} onChange={(e) => setLiq(e.target.value)}><option value="0">Any liquidity</option><option value="10">10+ HYPE</option><option value="50">50+ HYPE</option><option value="250">250+ HYPE</option></select></div>
    {r.error ? <Down error={r.error} retry={() => void r.refetch()} /> : !r.data ? <Loading /> : r.data.length === 0 ? <Empty>{dq || liq !== "0" ? "No token matches these filters." : sort === "safe" ? "No traded tokens in the last 24 hours." : "No launches yet. Yours can be the first."}</Empty> : <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{r.data.map((t) => <TokenCard key={t.id} t={t} />)}</div>}</>;
}
