"use client";
import { encodeSwap, erc20Abi, permit2Abi, type QuoteDto, type TokenDetail, V4 } from "@agorand/shared";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { encodeFunctionData, formatEther, type Hex, maxUint256, maxUint160 } from "viem";
import { usePublicClient } from "wagmi";
import { useChainActions, useTask } from "@/lib/actions";
import { api, useMe, useNow, useStatus, useWallet } from "@/lib/api";
import { fromWei, hype, left, num, pips, toWei } from "@/lib/format";
import { elysium } from "@/lib/wagmi";
import { Amount, Msg, Split, Tabs, WalletButton } from "./ui";
export function TradePanel({ t }: { t: TokenDetail }) {
  const { data: s } = useStatus(), { data: w } = useWallet(), me = useMe().data?.address, now = useNow(), client = usePublicClient({ chainId: elysium.id }), { address, send, wait } = useChainActions(), task = useTask();
  const [side, setSide] = useState<"buy" | "sell">("buy"), [amt, setAmt] = useState(""), [slip, setSlip] = useState("2"), [sure, setSure] = useState(false), [dq, setDq] = useState<bigint | null>(null);
  const wei = toWei(amt);
  useEffect(() => { const h = setTimeout(() => setDq(toWei(amt)), 250); return () => clearTimeout(h); }, [amt]);
  useEffect(() => setSure(false), [amt, side]);
  const held = useQuery({ queryKey: [`/wallet/token/${t.address}`, me], queryFn: () => api<{ amountWei: string }>(`/wallet/token/${t.address}`), enabled: !!me, refetchInterval: 10_000 });
  const waiting = now > 0 && t.openAt > now;
  const qp = `/tokens/${t.address}/quote?side=${side}&amount=${dq ?? 0n}`;
  const q = useQuery({ queryKey: [qp], queryFn: () => api<QuoteDto>(qp), enabled: dq !== null && !waiting, refetchInterval: 4000, placeholderData: keepPreviousData, retry: false });
  const fresh = dq !== null && dq === wei && q.data && !q.isPlaceholderData ? q.data : null;
  const slipBps = Math.round(Math.min(50, Math.max(0.1, Number(slip) || 2)) * 100), minOut = fresh ? (BigInt(fresh.outWei) * BigInt(10_000 - slipBps)) / 10_000n : 0n;
  const bal = side === "buy" ? (w?.hypeWei ? BigInt(w.hypeWei) : null) : held.data ? BigInt(held.data.amountWei) : null, bad = !!fresh && fresh.impactBps > 500, over = wei !== null && bal !== null && wei > bal;
  const unit = side === "buy" ? "HYPE" : t.symbol.slice(0, 8), out = side === "buy" ? `$${t.symbol}` : "HYPE";
  const trade = () => task.run(async (note) => {
    if (!wei || !fresh || !s) throw new Error("Wait for a fresh quote.");
    if (s.mode === "paper") { await api("/paper/trade", { key: crypto.randomUUID(), token: t.address, side, amountIn: wei.toString(), minOut: minOut.toString() }); }
    else {
      const token = t.address as Hex, hook = s.contracts.hook as Hex | null;
      if (!hook || !client || !address) throw new Error("Connect your wallet first.");
      if (side === "sell") {
        if ((await client.readContract({ address: token, abi: erc20Abi, functionName: "allowance", args: [address, V4.permit2] })) < wei) { note("Approve the token (first sale only)"); await wait(await send({ to: token, data: encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [V4.permit2, maxUint256] }) })); }
        const [a, exp] = await client.readContract({ address: V4.permit2, abi: permit2Abi, functionName: "allowance", args: [address, token, V4.universalRouter] });
        if (a < wei || exp <= Date.now() / 1000 + 60) { note("Allow the Uniswap router (30 days)"); await wait(await send({ to: V4.permit2, data: encodeFunctionData({ abi: permit2Abi, functionName: "approve", args: [token, V4.universalRouter, maxUint160, Math.floor(Date.now() / 1000) + 2_592_000] }) })); }
      }
      const x = encodeSwap({ token, hook, isBuy: side === "buy", amountIn: wei, minOut, deadline: BigInt(Math.floor(Date.now() / 1000) + 300) });
      const est = await client.estimateGas({ account: address, to: V4.universalRouter, ...x });
      note("Confirm the trade in your wallet");
      const h = await send({ to: V4.universalRouter, ...x, gas: (est * 130n) / 100n });
      note("Waiting for the chain");
      await wait(h);
    }
    setAmt("");
    return side === "buy" ? `Bought $${t.symbol}` : `Sold $${t.symbol}`;
  });
  return <section className="card p-5" aria-label="Trade"><Tabs items={[["buy", "Buy"], ["sell", "Sell"]] as const} value={side} set={(v) => { setSide(v); setAmt(""); }} />
    <div className="mb-1.5 mt-4 flex justify-between text-sm"><span className="font-bold">You pay</span>{me && <span className="num text-mute">Balance {num(fromWei(bal))}</span>}</div>
    <Amount label={`Amount in ${unit}`} value={amt} set={setAmt} unit={unit} />
    <div className="mt-2 grid grid-cols-4 gap-2">{(side === "buy" ? ["0.1", "0.5", "1", "5"] : ["25%", "50%", "75%", "100%"]).map((v) => <button key={v} className="min-h-11 rounded-xl border border-line bg-white text-sm font-bold hover:border-brand" disabled={side === "sell" && !bal} onClick={() => setAmt(side === "buy" ? v : formatEther(((bal ?? 0n) * BigInt(parseInt(v))) / 100n))}>{v}</button>)}</div>
    <div className="mt-4"><Split rows={[["You receive", fresh ? `${num(fromWei(fresh.outWei))} ${out}` : "–"], ["Smart fee now", pips((fresh?.hookFeePips ?? t.fee[side].hookFee) + (fresh?.lpFeePips ?? t.fee[side].lpFee))], ["Price impact", fresh ? `${(fresh.impactBps / 100).toFixed(2)}%` : "–"], ["Minimum received", fresh ? num(fromWei(minOut)) : "–"]]} /></div>
    <label className="mt-3 flex items-center justify-between text-sm text-mute">Slippage limit<span className="flex items-center gap-1"><input aria-label="Slippage percent" inputMode="decimal" className="num min-h-11 w-16 rounded-xl border border-line bg-white px-2 text-right font-bold text-ink" value={slip} onChange={(e) => { if (/^\d{0,2}(\.\d?)?$/.test(e.target.value)) setSlip(e.target.value); }} />%</span></label>
    {fresh && fresh.launchFeePips > t.curve.baseFee && <p className="mt-3 rounded-2xl bg-[#ffe3d1] px-4 py-3 text-sm">Launch fee is <b>{pips(fresh.launchFeePips)}</b> right now{fresh.hookFeeWei && <> and costs {hype(fresh.hookFeeWei)} on this trade</>}. It falls every minute until {pips(t.curve.baseFee)}.</p>}
    {bad && <label className="mt-3 flex min-h-11 items-center gap-3 rounded-2xl bg-[#ffe3d1] px-4 py-2 text-sm"><input type="checkbox" className="size-5 accent-deep" checked={sure} onChange={(e) => setSure(e.target.checked)} />This trade moves the price by {((fresh?.impactBps ?? 0) / 100).toFixed(1)}%. I understand.</label>}
    {q.error && dq !== null && <p role="alert" className="mt-3 text-sm font-semibold text-rust">{q.error.message}</p>}
    <div className="mt-4">{!me ? <div className="grid"><WalletButton /></div> : waiting ? <p className="rounded-2xl bg-ink px-4 py-3 text-center font-bold text-white">Public trading opens in {left(t.openAt, now)}</p> : <button className="btn-brand w-full" disabled={task.busy || !fresh || over || (bad && !sure)} onClick={() => void trade()}>{task.busy ? "Working…" : over ? `Not enough ${unit}` : side === "buy" ? `Buy $${t.symbol}` : `Sell $${t.symbol}`}</button>}</div><Msg t={task} /></section>;
}
