"use client";
import { factoryAbi, type LaunchDto, type LaunchInput, STREAM_DAYS, zLaunch } from "@agorand/shared";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { encodeFunctionData, type Hex } from "viem";
import { usePublicClient } from "wagmi";
import { Amount, Field, Msg, Proof, SignInGate, Split, Title, Toggle, TokenImg } from "@/components/ui";
import { explain, useChainActions, useTask } from "@/lib/actions";
import { api, useStatus, useWallet } from "@/lib/api";
import { fromWei, hype, num, toWei } from "@/lib/format";
import { elysium } from "@/lib/wagmi";

const BLANK = { name: "", symbol: "", description: "", imageUrl: "", x: "", telegram: "", website: "", liq: "10", priv: false, mins: "10", sell: false, days: 30 as 7 | 30 | 90, price: "5" };
/** Center-crops to a square in the browser. The server re-encodes it again. */
async function square(file: File): Promise<Blob> {
  const b = await createImageBitmap(file), s = Math.min(b.width, b.height), c = document.createElement("canvas");
  c.width = c.height = 512;
  c.getContext("2d")?.drawImage(b, (b.width - s) / 2, (b.height - s) / 2, s, s, 0, 0, 512, 512);
  return new Promise((ok, no) => c.toBlob((x) => (x ? ok(x) : no(new Error("That image could not be read."))), "image/png"));
}
const LAUNCH_GAS = 2_600_000n; // measured ~1.6M on an Elysium fork
export default function Launch() {
  const { data: s } = useStatus(), { data: w } = useWallet(), client = usePublicClient({ chainId: elysium.id }), { address, send, wait, ensureChain } = useChainActions();
  const [f, setF] = useState(BLANK), [touched, setTouched] = useState(false), [l, setL] = useState<LaunchDto | null>(null), [gas, setGas] = useState<bigint | null>(null), [stage, setStage] = useState(0);
  const key = useRef(""), up = useTask(), go = useTask();
  useEffect(() => { key.current ||= crypto.randomUUID(); }, []);
  useEffect(() => { client?.getGasPrice().then((p) => setGas(p * LAUNCH_GAS)).catch(() => setGas(null)); }, [client]);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((o) => ({ ...o, [k]: v }));
  const input: LaunchInput = { key: "00000000-0000-4000-8000-000000000000", name: f.name, symbol: f.symbol, description: f.description, imageUrl: f.imageUrl, x: f.x, telegram: f.telegram, website: f.website, hypeLiquidity: (toWei(f.liq) ?? 0n).toString(), privateMinutes: f.priv ? Number(f.mins) || 0 : 0, ...(f.sell ? { stream: { days: f.days, price: (toWei(f.price) ?? 0n).toString() } } : {}) };
  const parsed = zLaunch.safeParse(input);
  const err = (p: string) => (touched && !parsed.success ? (parsed.error.issues.find((i) => i.path[0] === p)?.message ?? null) : null);
  const fee = s ? BigInt(s.launchFeeWei) : 0n, liq = toWei(f.liq) ?? 0n, live = s?.mode === "live", total = liq + fee + (live ? (gas ?? 0n) : 0n);
  const bal = w?.hypeWei ? BigInt(w.hypeWei) : null, shortOf = bal !== null && bal < total;

  const start = () => go.run(async (note) => {
    setTouched(true);
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the form.");
    if (!s) throw new Error("The Agorand API is not responding.");
    if (shortOf) throw new Error(`You need ${hype(total)} but have ${hype(bal)}.`);
    setStage(1);
    // The same key always returns the same launch, so retrying never creates a second one.
    let d = await api<LaunchDto>("/launches", { ...input, key: key.current });
    setL(d);
    setStage(2);
    if (s.mode === "paper") { d = await api<LaunchDto>(`/launches/${d.id}/paper`, {}); }
    else {
      if (d.status === "DRAFT" || d.status === "FAILED") {
        const factory = s.contracts.factory as Hex | null;
        if (!factory || !address || !client) throw new Error("Connect your wallet first.");
        await ensureChain();
        const value = liq + BigInt(d.launchFeeWei);
        const data = encodeFunctionData({ abi: factoryAbi, functionName: "launch", args: [d.launchKey as Hex, d.name, d.symbol, input.privateMinutes * 60, BigInt(d.launchFeeWei)] });
        note("Checking gas and balance");
        const est = await client.estimateGas({ account: address, to: factory, data, value }).catch((e: unknown) => { throw new Error(`This launch would fail: ${explain(e)}`); });
        note("Confirm the launch in your wallet");
        const hash = await send({ to: factory, data, value, gas: (est * 125n) / 100n });
        d = await api<LaunchDto>(`/launches/${d.id}/submitted`, { txHash: hash });
        setL(d);
      }
      setStage(3);
      note("Waiting for the transaction");
      if (d.txHash) await wait(d.txHash as Hex);
      note("Waiting for the indexer to confirm it");
      for (let i = 0; i < 120 && d.status === "SUBMITTED"; i++) { await new Promise((r) => setTimeout(r, 1500)); d = await api<LaunchDto>(`/launches/${d.id}`); setL(d); }
      if (d.status !== "LIVE") throw new Error(d.error ?? "Still confirming. Press Retry to check again. No second launch will be sent.");
    }
    setL(d); setStage(5);
    return `$${d.symbol} is live`;
  });
  const done = l?.status === "LIVE", locked = go.busy || stage > 0;
  const steps: [string, boolean, boolean][] = [["Details saved, ticker reserved", !!l, stage === 1], [live ? "Launch signed in your wallet" : "Launch simulated (paper mode)", stage >= 3 || done, stage === 2], ["Token deployed, 1B fixed supply", !!l?.steps.deployed, stage === 3], ["Uniswap v4 pool opened with the Agorand hook", !!l?.steps.pool, stage === 3], ["Liquidity added", !!l?.steps.liquidity, stage === 3], ["LP position locked forever", !!l?.steps.locked, stage === 3]];
  return <><Title sub="One transaction deploys the token, opens its pool, adds liquidity and locks it forever.">Launch a token</Title>
    <SignInGate text="Connect your wallet to launch a token."><div className="grid items-start gap-6 lg:grid-cols-[1.4fr_1fr]">
      <fieldset disabled={locked} className="card space-y-5 p-5 sm:p-7">
        <div className="flex items-center gap-4"><TokenImg src={f.imageUrl} size={88} /><div><label className="btn-ghost cursor-pointer">{up.busy ? "Uploading…" : "Upload image"}<input data-testid="image" type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void up.run(async () => { if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw new Error("Upload a PNG, JPG, WebP or GIF."); if (file.size > 10_000_000) throw new Error("Images can be at most 10 MB."); const fd = new FormData(); fd.append("file", await square(file), "token.png"); set("imageUrl", (await api<{ url: string }>("/upload", fd)).url); }); }} /></label><p className="mt-1.5 text-xs text-mute">Cropped to a square</p>{(up.error || err("imageUrl")) && <p role="alert" className="text-xs font-semibold text-rust">{up.error ?? err("imageUrl")}</p>}</div></div>
        <div className="grid gap-5 sm:grid-cols-[2fr_1fr]"><Field label="Name" error={err("name")}>{(id) => <input id={id} className="field" maxLength={32} value={f.name} onChange={(e) => set("name", e.target.value)} />}</Field><Field label="Ticker" error={err("symbol")}>{(id) => <input id={id} className="field uppercase" maxLength={10} value={f.symbol} onChange={(e) => set("symbol", e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} />}</Field></div>
        <Field label="Description" error={err("description")} hint={`${f.description.length}/500`}>{(id) => <textarea id={id} className="field min-h-28 py-3" maxLength={500} value={f.description} onChange={(e) => set("description", e.target.value)} />}</Field>
        <div className="grid gap-5 sm:grid-cols-3">{([["x", "X link", "https://x.com/…"], ["telegram", "Telegram link", "https://t.me/…"], ["website", "Website", "https://…"]] as const).map(([k, n, p]) => <Field key={k} label={n} error={err(k)}>{(id) => <input id={id} className="field" inputMode="url" placeholder={p} value={f[k]} onChange={(e) => set(k, e.target.value)} />}</Field>)}</div>
        <Field label="Initial liquidity" error={err("hypeLiquidity")} hint="Locked forever with the whole token supply. You cannot take it back.">{(id) => <Amount id={id} value={f.liq} set={(v) => set("liq", v)} unit="HYPE" />}</Field>
        <div className="divide-y divide-line rounded-2xl border border-line px-4">
          <div className="py-2"><Toggle label="Private first-buy window" hint="Buyers pool HYPE and fill together at one price before public trading opens." on={f.priv} set={(v) => set("priv", v)} />{f.priv && <div className="pb-3"><Field label="Window length in minutes (1 to 60)">{(id) => <input id={id} className="field" inputMode="numeric" value={f.mins} onChange={(e) => set("mins", e.target.value.replace(/\D/g, "").slice(0, 2))} />}</Field></div>}</div>
          <div className="py-2"><Toggle label="Sell my fee stream" hint="Lists your creator fees for sale the moment the token is live." on={f.sell} set={(v) => set("sell", v)} />{f.sell && <div className="grid gap-3 pb-3 sm:grid-cols-2"><Field label="Period">{(id) => <select id={id} className="field" value={f.days} onChange={(e) => set("days", Number(e.target.value) as 7 | 30 | 90)}>{STREAM_DAYS.map((d) => <option key={d} value={d}>{d} days</option>)}</select>}</Field><Field label="Price" error={err("stream")}>{(id) => <Amount id={id} value={f.price} set={(v) => set("price", v)} unit="HYPE" />}</Field></div>}</div>
        </div>
      </fieldset>
      <div className="space-y-5 lg:sticky lg:top-20">
        <section className="card p-5" aria-label="Preview"><p className="mb-3 text-xs font-bold text-mute">Preview</p><div className="flex items-center gap-3"><TokenImg src={f.imageUrl} size={64} /><div className="min-w-0"><p className="truncate text-xl font-black">{f.name || "Token name"}</p><p className="text-mute">${f.symbol || "TICKER"}</p></div></div>{f.description && <p className="mt-3 break-words text-sm text-mute">{f.description}</p>}<p className="mt-3 text-sm">Opening market cap <b className="num">{num(fromWei(liq))} HYPE</b></p></section>
        <section className="card p-5"><h2 className="mb-3 font-black">Cost</h2><Split rows={[["Liquidity (locked)", hype(liq)], ["Launch fee", s ? hype(fee) : "–"], ["Gas (estimate)", live ? (gas === null ? "Unavailable" : hype(gas)) : "None in paper mode"], ["Total", <b key="t">{hype(total)}</b>], ["Your wallet", hype(bal)]]} />
          {!done && <button className="btn-brand mt-5 w-full" disabled={go.busy || !s || s.paused.all || s.paused.launches} onClick={() => void start()}>{go.busy ? "Launching…" : go.error && l ? "Retry" : s?.paused.all || s?.paused.launches ? "Launches are paused" : "Launch token"}</button>}
          {go.error && !go.busy && stage > 0 && (!l || l.status === "DRAFT" || l.status === "FAILED") && <button className="btn-ghost mt-2 w-full" onClick={() => { key.current = crypto.randomUUID(); setL(null); setStage(0); }}>Edit details</button>}
          <Msg t={go} /></section>
        {stage > 0 && <ol className="card space-y-3 p-5" aria-label="Launch progress">{steps.map(([t, ok, busy]) => <li key={t} className="flex items-center gap-3 text-sm"><span className={`grid size-7 shrink-0 place-items-center rounded-full font-bold ${ok ? "bg-lime" : busy && go.busy ? "animate-pulse bg-brand" : "bg-line"}`}>{ok ? "✓" : ""}</span><span className={ok ? "font-semibold" : "text-mute"}>{t}</span></li>)}
          {l?.txHash && <li className="break-all pt-2 text-xs text-mute">Transaction: <Proof status={s} kind="tx" id={l.txHash}>{l.txHash}</Proof></li>}{done && l.address && <li><Link className="btn-ink w-full" href={`/app/token/${l.address}`}>Open token page</Link></li>}</ol>}
      </div></div></SignInGate></>;
}
