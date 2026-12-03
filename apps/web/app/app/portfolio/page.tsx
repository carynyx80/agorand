"use client";
import { useState } from "react";
import { Profile } from "@/components/profile";
import { Amount, Msg, SignInGate, Stat, Tabs, Title } from "@/components/ui";
import { useChainActions, useTask } from "@/lib/actions";
import { api, useStatus, useWallet } from "@/lib/api";
import { hype, toWei } from "@/lib/format";
export default function Portfolio() {
  const { data: w } = useWallet(), { data: s } = useStatus(), { deposit } = useChainActions(), t = useTask(), [side, setSide] = useState<"deposit" | "withdraw">("deposit"), [a, setA] = useState(""), wei = toWei(a), paused = side === "withdraw" && (s?.paused.payouts || s?.paused.all);
  return <><Title sub="Your wallet, your Agorand balance and everything you own here.">Portfolio</Title><SignInGate><div className="mb-8 grid items-start gap-4 lg:grid-cols-[1fr_360px]"><div className="grid grid-cols-2 gap-3"><Stat label={s?.mode === "paper" ? "Paper wallet" : "Wallet"} value={hype(w?.hypeWei)} /><Stat label="Agorand balance" value={hype(w?.balanceWei)} note="Pays for streams, index and private buys" /><Stat label="Stream earnings" value={hype(w?.streamWei)} note="Paid out every hour from 0.01 HYPE" /><Stat label="Cashback" value={hype(w?.cashbackWei)} /></div>
    <section className="card p-5"><Tabs items={[["deposit", "Deposit"], ["withdraw", "Withdraw"]] as const} value={side} set={setSide} /><div className="mt-4"><Amount label={`${side} amount`} value={a} set={setA} unit="HYPE" /></div><button className="btn-brand mt-3 w-full" disabled={t.busy || !wei || !s || paused} onClick={() => void t.run(async (note) => { if (!wei || !s) return; if (side === "deposit") await deposit(s, wei, note); else await api("/withdraw", { key: crypto.randomUUID(), amount: wei.toString() }); setA(""); return side === "deposit" ? "Deposit credited" : "Withdrawal queued"; })}>{paused ? "Payouts are paused" : t.busy ? "Working…" : side === "deposit" ? "Deposit" : "Withdraw"}</button><Msg t={t} /></section></div>{w && <Profile address={w.address} />}</SignInGate></>;
}
