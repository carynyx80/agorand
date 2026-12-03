"use client";
import type { PrivateDto } from "@agorand/shared";
import Link from "next/link";
import { useState } from "react";
import { Amount, Down, Empty, Field, Loading, Msg, Split, Title, TokenImg } from "@/components/ui";
import { useChainActions, useTask } from "@/lib/actions";
import { api, useApi, useMe, useNow, useStatus } from "@/lib/api";
import { fromWei, hype, left, num, toWei } from "@/lib/format";
export default function Private() {
  const r = useApi<PrivateDto[]>("/private", 5000);
  return <><Title sub="Pool HYPE before public trading opens. One buy, one price, split pro-rata, claimed to any wallet.">Private Launches</Title><p className="mb-5 max-w-3xl rounded-2xl border border-line bg-white px-4 py-3 text-sm text-mute"><b className="text-ink">What this hides.</b> Your wallet does not appear as a buyer on chain. Your deposit to Agorand is still public, Agorand keeps records, and matching amounts could let someone link the two.</p>{r.error && !r.data ? <Down error={r.error} /> : !r.data ? <Loading /> : !r.data.length ? <Empty><p>No private windows yet.<br /><Link className="underline" href="/app/launch">Launch with one</Link></p></Empty> : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{r.data.map((x) => <Round key={x.tokenId} x={x} />)}</div>}</>;
}
function Round({ x }: { x: PrivateDto }) {
  const now = useNow(), me = useMe().data?.address, { data: s } = useStatus(), { fund } = useChainActions(), t = useTask(), [a, setA] = useState(""), [to, setTo] = useState(""), open = x.status === "OPEN" && now > 0 && now < x.closesAt, wei = toWei(a);
  return <article className="card p-5"><div className="mb-4 flex items-center gap-3"><TokenImg src={x.imageUrl} /><div><h2 className="font-black">{x.name}</h2><Link className="text-sm text-mute underline" href={`/app/token/${x.token}`}>${x.symbol}</Link></div><span className={`chip ml-auto ${open ? "bg-lime text-ink" : ""}`}>{open ? "Open" : x.status === "FILLED" ? "Filled" : x.status === "REFUNDED" ? "Refunded" : "Filling"}</span></div>
    <Split rows={[["Pooled", `${hype(x.totalWei)} of ${x.capTotalHype}`], ["Buyers", String(x.commits)], ["Cap per wallet", `${x.capPerWalletHype} HYPE`], [open ? "Closes in" : "Public open", now ? (open ? left(x.closesAt, now) : x.openAt > now ? left(x.openAt, now) : "Open now") : "–"], ...(x.my ? [["You put in", hype(x.my.amountWei)], ["You get", x.my.status === "REFUNDED" ? `${hype(x.my.refundWei)} refunded` : BigInt(x.my.tokensWei) > 0n ? `${num(fromWei(x.my.tokensWei))} $${x.symbol}` : "After the window"]] as [string, string][] : [])]} />
    {open && (me ? <div className="mt-4 space-y-2"><Amount label="HYPE to commit" value={a} set={setA} unit="HYPE" /><button className="btn-brand w-full" disabled={t.busy || !wei} onClick={() => void t.run(async (note) => { if (!s || !wei) return; await fund(s, wei, note); await api(`/private/${x.tokenId}/commit`, { key: crypto.randomUUID(), amount: wei.toString() }); setA(""); return "You are in"; })}>Commit</button></div> : <p className="mt-4 text-sm font-semibold">Connect your wallet to join.</p>)}
    {x.my?.status === "CLAIMABLE" && now >= x.openAt && <div className="mt-4 space-y-3"><Field label="Send tokens to" hint="Any wallet you control. This cannot be changed later.">{(id) => <input id={id} className="field" placeholder="0x…" value={to} onChange={(e) => setTo(e.target.value.trim())} />}</Field><button className="btn-brand w-full" disabled={t.busy || !/^0x[0-9a-fA-F]{40}$/.test(to)} onClick={() => void t.run(async () => { await api(`/private/${x.tokenId}/claim`, { key: crypto.randomUUID(), to }); return "Claimed. Tokens are on their way."; })}>Claim tokens</button></div>}{x.my?.status === "CLAIMED" && <p className="mt-4 text-sm font-semibold">✓ Claimed</p>}<Msg t={t} /></article>;
}
