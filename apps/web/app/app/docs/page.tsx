"use client";
import type { ReactNode } from "react";
import { Proof, Split, Title } from "@/components/ui";
import { useStatus } from "@/lib/api";
import { pips } from "@/lib/format";
const P = ({ h, children }: { h: string; children: ReactNode }) => <section className="border-t border-line py-6"><h2 className="mb-2 text-2xl font-black">{h}</h2><div className="max-w-2xl space-y-3 text-mute">{children}</div></section>;
export default function Docs() {
  const { data: s } = useStatus();
  return <><Title sub="How Agorand works, and what you are trusting.">Docs</Title>
    <P h="Launching"><p>One transaction deploys a fixed-supply token (1 billion, no owner, no mint), opens a Uniswap v4 pool, adds the whole supply plus your HYPE, and sends the LP position to the locker. Sending it twice fails, because the token address is derived from your launch ID.</p></P>
    <P h="Smart fees"><p>The launch fee starts at {s ? pips(s.curve.steps[0] ?? 0) : "–"} and steps down to {s ? pips(s.curve.baseFee) : "–"}. A volatility part is added when the price moves hard, and fades over {s ? s.curve.volWindow / 60 : "–"} minutes. A drift part is charged only to trades that close a gap to the reference price, and it stays in the pool.</p><p>The reference price is a Hyperliquid market when one exists for the token. Most new tokens have none. For those, the recent USD price of the token is converted with the live Hyperliquid HYPE price.</p><p>Each pool keeps the curve it launched with. Admin changes only affect new pools.</p></P>
    <P h="Who gets the fee">{s && <Split rows={[["Creator or stream owner", `${s.creatorBps / 100}%`], ["Cashback, up to", `${s.cashbackBps / 100}%`], ["Platform", `${(10_000 - s.creatorBps - s.cashbackBps) / 100}% plus unearned cashback`]]} />}</P>
    <P h="What you are trusting"><p>Trading is non-custodial. The Agorand balance, index, fee streams, cashback and private windows are custodial: the company wallet holds the assets and a ledger records who owns them. The ledger is compared with the wallet every 5 minutes, and payouts stop if the wallet is short.</p><p>The contracts are {s?.audited ? "audited" : "not audited"}. Tokens launched here are made by strangers and can go to zero.</p></P>
    <P h="Contracts">{s && <Split rows={([["Factory", s.contracts.factory], ["Fee hook", s.contracts.hook], ["LP locker", s.contracts.locker], ["Company wallet", s.companyWallet], ["Uniswap Universal Router", s.contracts.universalRouter]] as const).map(([k, v]) => [k, v ? <span key={k} className="break-all"><Proof status={s} kind="address" id={v}>{v}</Proof></span> : "Not deployed yet"])} />}</P></>;
}
