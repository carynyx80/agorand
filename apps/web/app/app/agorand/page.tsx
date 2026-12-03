"use client";
import { CASHBACK_TIERS } from "@agorand/shared";
import Link from "next/link";
import { Proof, Stat, Title } from "@/components/ui";
import { useStatus } from "@/lib/api";
import { num } from "@/lib/format";
export default function P() { const { data: s } = useStatus(); return <><Title sub="Holding $AGORAND raises your share of cashback. That is all it does today.">$AGORAND</Title><div className="grid gap-3 sm:grid-cols-2"><Stat label="Contract" value={s?.token ? <span className="break-all text-base"><Proof status={s} kind="token" id={s.token}>{s.token}</Proof></span> : "Not launched yet"} note={s?.token ? "Only this address is real." : "Any token using this name today is fake."} /><Stat label="Top tier" value={`${num(CASHBACK_TIERS[4].min)} tokens`} note={s ? `${s.cashbackBps / 100}% of every fee you pay comes back` : undefined} /></div><Link href="/app/cashback" className="btn-brand mt-5">See the tiers</Link></>; }
