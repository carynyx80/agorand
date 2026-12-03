"use client";
import { CASHBACK_TIERS } from "@agorand/shared";
import { Msg, SignInGate, Stat, Title } from "@/components/ui";
import { useTask } from "@/lib/actions";
import { api, useStatus, useWallet } from "@/lib/api";
import { fromWei, hype, num } from "@/lib/format";
export default function Cashback() {
  const { data: w } = useWallet(), { data: s } = useStatus(), t = useTask(), can = w && BigInt(w.cashbackWei) >= 10n ** 15n;
  return <><Title sub="Every trade on an Agorand pool returns part of the fee to you in HYPE.">Cashback</Title><SignInGate text="Connect your wallet to see your cashback."><div className="grid gap-3 sm:grid-cols-3"><Stat label="Ready to claim" value={hype(w?.cashbackWei)} /><Stat label="Your tier" value={w?.tier ?? "–"} /><Stat label="Your $AGORAND" value={s?.token ? num(fromWei(w?.agorandWei)) : "Token not live"} /></div><div className="card mt-4 p-5"><button className="btn-brand w-full sm:w-auto" disabled={t.busy || !can || s?.paused.payouts || s?.paused.all} onClick={() => void t.run(async () => { await api("/cashback/claim", { key: crypto.randomUUID() }); return "Claimed. The payout is on its way to your wallet."; })}>{s?.paused.payouts || s?.paused.all ? "Payouts are paused" : "Claim cashback"}</button><p className="mt-2 text-xs text-mute">Minimum claim is 0.001 HYPE.</p><Msg t={t} /></div></SignInGate>
    <section className="card mt-6 overflow-x-auto p-5"><h2 className="mb-3 text-xl font-black">Tiers</h2><table className="num w-full text-sm"><thead><tr className="text-left text-mute"><th className="pb-2">Tier</th><th>$AGORAND held</th><th className="text-right">Share of each fee</th></tr></thead><tbody>{CASHBACK_TIERS.map((x) => <tr key={x.name} className={`border-t border-line ${w?.tier === x.name ? "font-bold" : ""}`}><td className="py-3">{x.name}{w?.tier === x.name && " (you)"}</td><td>{num(x.min)}+</td><td className="text-right">{s ? `${((s.cashbackBps * x.shareBps) / 1e6).toFixed(1)}%` : "–"}</td></tr>)}</tbody></table></section></>;
}
