"use client";
import type { StatsDto } from "@agorand/shared";
import { LazyMotion, domAnimation, m } from "framer-motion";
import Image from "next/image";
import { type ReactNode, useEffect, useState } from "react";
import { DEFAULT_CURVE } from "@agorand/shared/fees";
import { hype, pips } from "@/lib/format";
import { useEnter } from "./cinematic";
import { HeroOrb } from "./hero-orb";
import { FeeSteps } from "./fee-steps";

const X_URL = process.env.NEXT_PUBLIC_X_URL || "https://x.com/Agorandxx";
const Reveal = ({ children, className = "", delay = 0 }: { children: ReactNode; className?: string; delay?: number }) => <m.div className={className} initial={{ opacity: 0, y: 28 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, margin: "-60px" }} transition={{ duration: 0.6, delay, ease: [0.2, 0.7, 0.2, 1] }}>{children}</m.div>;
const FEATURES = [
  ["Locked Forever", "Liquidity cannot leave. Ever.", "The LP position goes to a locker contract with no withdraw function. Every token page links to the proof on chain."],
  ["Sell Your Fee Stream", "Get paid up front without selling a token.", "Sell 7, 30 or 90 days of your trading fees at a fixed price or by auction. The buyer collects the fees. Your chart never sees a dev dump."],
  ["Cashback", "Trade, and get HYPE back.", "Every trade returns part of the fee to the trader. Hold more $AGORAND and your share goes up."],
  ["Top 10 Index", "One deposit, the ten best launches.", "Ranked by volume, holders, liquidity and age, with thin and rug-prone tokens filtered out. Rebalanced every day."],
  ["Private Window", "Buy first without showing your wallet.", "Deposits are pooled, filled in one buy at one price, then claimed to any wallet once the window ends."],
] as const;
const FAQ = [
  ["What stops a sniper?", "The fee. A buy in the first minute pays 25%, and selling straight back pays it again, so an instant flip loses over 40%. The fee falls every minute until it reaches 1%."],
  ["Who gets the fee?", "It is split between the token creator, the trader as cashback, and the platform. The current split is shown in the Docs page of the app."],
  ["Can the creator pull liquidity?", "No. The position is owned by a locker contract that has no function to move it or remove liquidity."],
  ["Is it audited?", "Not yet. The app shows a Beta, unaudited badge until an audit is done. Only use money you can afford to lose."],
  ["Where is my money held?", "Tokens you trade stay in your own wallet. HYPE used for the index, private windows and fee streams is held by the Agorand company wallet and tracked in a ledger, so you are trusting the operator with it."],
] as const;

export function Home() {
  const enter = useEnter();
  const [stats, setStats] = useState<StatsDto | null | "down">(null);
  useEffect(() => {
    const load = () => fetch("/api/stats").then((r) => (r.ok ? (r.json() as Promise<StatsDto>) : Promise.reject(new Error("down")))).then(setStats).catch(() => setStats("down"));
    const t = setTimeout(load, 300), i = setInterval(load, 20_000);
    return () => { clearTimeout(t); clearInterval(i); };
  }, []);
  const s = stats && stats !== "down" ? stats : null;
  const items = s?.recent.length ? s.recent : null;
  return (
    <LazyMotion features={domAnimation}>
      <header className="sticky top-0 z-40 border-b border-line/70 bg-cream/80 backdrop-blur-lg">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4">
          <a href="#top" className="flex min-h-11 items-center gap-2 text-xl font-black tracking-tight"><Image src="/logo.png" alt="" width={36} height={36} priority /> AGORAND</a>
          <nav className="hidden gap-7 text-sm font-semibold md:flex"><a href="#fees">Smart fees</a><a href="#features">Features</a><a href="#versus">Sniper vs Agorand</a><a href="#faq">FAQ</a></nav>
          <button className="btn-ink" onClick={enter}>Enter App</button>
        </div>
      </header>
      <main id="top">
        <section className="mx-auto grid max-w-7xl items-center gap-4 px-4 pb-10 pt-10 lg:min-h-[calc(100svh-8rem)] lg:grid-cols-[1.15fr_1fr]">
          <div>
            <p className="chip mb-5"><span className="size-2 rounded-full bg-lime ring-1 ring-ink/20" />On Elysium mainnet, gas in HYPE</p>
            <h1 className="text-[clamp(3.1rem,11vw,8rem)] font-black leading-[0.88]">LAUNCH<br />WITHOUT<br /><span className="text-brand">THE SNIPERS.</span></h1>
            <p className="mt-6 max-w-xl text-lg text-mute">The fee starts at 25% and falls to 1% in ten minutes. Bots pay. Creators earn. Liquidity is locked forever.</p>
            <div className="mt-8 flex flex-wrap gap-3"><button className="btn-brand min-h-14 px-9 text-lg" onClick={enter}>Enter App</button><a className="btn-ghost min-h-14 px-7" href="#fees">See how it works</a></div>
          </div>
          <HeroOrb />
        </section>
        {s?.mode === "paper" && <p className="bg-lime px-4 py-2 text-center text-sm font-semibold text-ink">Paper mode: every launch, trade and number below is simulated.</p>}
        <section aria-label={s?.mode === "paper" ? "Simulated launches" : "Live launches"} className="h-14 overflow-hidden bg-ink text-white">
          {items ? <div className="flex h-full w-max items-center" style={{ animation: "ticker 40s linear infinite" }}>{[0, 1].map((k) => <div key={k} aria-hidden={k === 1} className="flex min-w-[100vw] shrink-0 items-center justify-around">{items.map((t) => <span key={t.address} className="flex items-center gap-2 px-6 text-sm"><span className="size-2 rounded-full bg-lime" /><b>${t.symbol}</b><span className="text-white/70">sniper tax {hype(t.sniperTaxWei)}</span></span>)}</div>)}</div>
            : <p className="grid h-full place-items-center px-4 text-center text-sm text-white/80">{stats === "down" ? "Live data is unavailable right now." : s ? "No launches yet. The first one will show up here." : "Loading live launches…"}</p>}
        </section>
        <section className="mx-auto grid max-w-7xl grid-cols-2 gap-3 px-4 py-14 lg:grid-cols-4">
          {([["Tokens launched", s ? String(s.tokens) : null], ["Volume", s ? hype(s.volumeWei) : null], ["Sniper tax collected", s ? hype(s.sniperTaxWei) : null], ["Earned by creators", s ? hype(s.creatorPaidWei) : null]] as const).map(([l, v]) => <div key={l} className="card p-5"><p className="text-sm text-mute">{l}</p><p className="mt-1 text-2xl font-black sm:text-3xl">{v ?? "–"}</p></div>)}
        </section>
        <section id="fees" className="scroll-mt-20 bg-white py-20">
          <div className="mx-auto grid max-w-7xl items-center gap-10 px-4 lg:grid-cols-2">
            <Reveal><h2 className="text-5xl font-black leading-none sm:text-7xl">Smart Fees</h2><p className="mt-6 max-w-lg text-lg text-mute">The fee lives in a Uniswap v4 hook, so every trade pays it, whichever app it comes from. It falls each minute after launch, rises when the price swings hard, and rises again when the pool drifts from the Hyperliquid reference price.</p></Reveal>
            <Reveal delay={0.1} className="card p-5 sm:p-7"><h3 className="mb-1 font-bold">Default launch fee</h3><p className="mb-4 text-sm text-mute">Percent of each trade, by minute after open</p><FeeSteps curve={DEFAULT_CURVE} /></Reveal>
          </div>
        </section>
        <section id="features" className="mx-auto max-w-7xl scroll-mt-20 px-4 py-20">
          {FEATURES.map(([name, head, body], i) => <Reveal key={name} className="grid gap-4 border-t border-line py-12 lg:grid-cols-[1fr_1.2fr]"><h2 className="text-4xl font-black leading-none sm:text-6xl">{name}</h2><div><h3 className="text-2xl font-bold">{head}</h3><p className="mt-3 max-w-xl text-lg text-mute">{body}</p>{i === 0 && <p className="chip mt-5 bg-lime text-ink">Liquidity locked forever</p>}</div></Reveal>)}
        </section>
        <Versus />
        <section id="faq" className="mx-auto max-w-3xl scroll-mt-20 px-4 py-20"><h2 className="mb-8 text-5xl font-black">Questions</h2>{FAQ.map(([q, a]) => <details key={q} className="group border-t border-line"><summary className="flex min-h-16 list-none items-center justify-between gap-4 text-lg font-bold">{q}<span className="text-2xl transition group-open:rotate-45">+</span></summary><p className="pb-6 text-mute">{a}</p></details>)}</section>
        <section className="px-4 pb-16"><div className="mx-auto max-w-7xl rounded-[2.5rem] bg-brand px-6 py-20 text-center"><h2 className="text-[clamp(2.6rem,8vw,6rem)] font-black leading-none">Your launch. Your fees.</h2><button className="btn-ink mt-9 min-h-16 px-12 text-xl" onClick={enter}>Enter App</button></div></section>
      </main>
      <footer className="border-t border-line"><div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-8 text-sm text-mute"><span className="flex items-center gap-2 font-bold text-ink"><Image src="/logo.png" alt="" width={28} height={28} />AGORAND</span><span>Beta, unaudited. Tokens can go to zero.</span><a href={X_URL} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-bold text-ink underline">Follow on X</a></div></footer>
    </LazyMotion>
  );
}
/** The numbers are computed from the real fee curve: a 10 HYPE buy in minute one, sold straight back with no one else trading. */
function Versus() {
  const fee = DEFAULT_CURVE.steps[0] ?? 0, back = 10 * (1 - fee / 1e6) ** 2;
  const bar = (w: number, c: string) => <div className="h-5 overflow-hidden rounded-full bg-white/10"><m.div className={`h-full rounded-full ${c}`} initial={{ width: "100%" }} whileInView={{ width: `${w}%` }} viewport={{ once: true, amount: 1 }} transition={{ duration: 1.6, ease: "easeInOut", delay: 0.3 }} /></div>;
  return (
    <section id="versus" className="scroll-mt-16 bg-ink py-20 text-white"><div className="mx-auto max-w-7xl px-4"><h2 className="text-5xl font-black sm:text-7xl">Sniper vs Agorand</h2><p className="mt-4 max-w-2xl text-white/70">A bot buys 10 HYPE in the first minute and sells straight back, with nobody else trading. Slippage is ignored.</p>
      <div className="mt-10 grid gap-4 md:grid-cols-2">
        <div className="rounded-3xl border border-white/15 p-7"><h3 className="text-xl font-bold">Pool with a flat 1% fee</h3><p className="my-5 text-5xl font-black">{(10 * 0.99 ** 2).toFixed(2)} HYPE back</p>{bar(98, "bg-white/60")}<p className="mt-4 text-white/70">Being wrong costs the bot 2%, so it can afford to snipe everything.</p></div>
        <div className="rounded-3xl border border-brand bg-brand/10 p-7"><h3 className="text-xl font-bold">Agorand at {pips(fee)}</h3><p className="my-5 text-5xl font-black text-brand">{back.toFixed(2)} HYPE back</p>{bar(back * 10, "bg-brand")}<p className="mt-4 text-white/70">The other {(10 - back).toFixed(2)} HYPE goes to the creator, cashback and the platform.</p></div>
      </div></div></section>
  );
}
