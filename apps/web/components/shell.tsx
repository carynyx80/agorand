"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { useLive, useStatus, useWallet } from "@/lib/api";
import { WalletButton } from "./ui";
const X_URL = process.env.NEXT_PUBLIC_X_URL || "https://x.com/Agorandxx";
const XLink = ({ compact }: { compact: boolean }) => <a href={X_URL} target="_blank" rel="noreferrer" title="Follow on X" className="flex min-h-11 items-center gap-3 rounded-2xl px-3 text-sm font-bold text-mute hover:bg-white hover:text-ink"><svg aria-hidden viewBox="0 0 24 24" className="size-5 shrink-0" fill="currentColor"><path d="M17.8 3h3.1l-6.8 7.8 8 10.2h-6.3l-4.9-6.4L5.3 21H2.2l7.3-8.3L1.8 3h6.4l4.4 5.9zm-1.1 16.2h1.7L7.4 4.7H5.6z" /></svg>{!compact && "Follow on X"}</a>;
const NAV: [string, string, string][] = [
  ["discover", "Discover", "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 5 5"], ["launch", "Launch", "M12 3c4 3 5 7 5 11l-2 3H9l-2-3c0-4 1-8 5-11Zm0 6v3M9 20h6"], ["portfolio", "Portfolio", "M4 8h16v11H4zM8 8V5h8v3M4 13h16"], ["streams", "Fee Streams", "M3 8c3-3 6 3 9 0s6 3 9 0M3 15c3-3 6 3 9 0s6 3 9 0"], ["cashback", "Cashback", "M4 12a8 8 0 1 0 3-6M4 4v4h4M12 8v8M9.500 10h5M9.500 14h5"],
  ["top10", "Top 10 Index", "M4 20V10M10 20V4M16 20v-7M21 20H3"], ["private", "Private Launches", "M6 11h12v9H6zM9 11V7a3 3 0 0 1 6 0v4"], ["leaderboard", "Leaderboard", "M8 4h8v6a4 4 0 0 1-8 0zM8 6H4c0 3 1 5 4 5M16 6h4c0 3-1 5-4 5M12 14v5M8 20h8"], ["agorand", "$AGORAND", "M12 3l8 5v8l-8 5-8-5V8zM12 8v8"], ["docs", "Docs", "M6 3h9l4 4v14H6zM9 11h7M9 15h7"], ["admin", "Admin", "M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"],
];
export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname(), live = useLive(), { data: s, error } = useStatus(), { data: w } = useWallet();
  const [slim, setSlim] = useState(false), [drawer, setDrawer] = useState(false);
  useEffect(() => { try { setSlim(localStorage.getItem("agorand-slim") === "1"); } catch { /* blocked */ } }, []);
  useEffect(() => setDrawer(false), [path]);
  useEffect(() => { if (!drawer) return; const k = (e: KeyboardEvent) => { if (e.key === "Escape") setDrawer(false); }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [drawer]);
  const toggle = () => setSlim((v) => { try { localStorage.setItem("agorand-slim", v ? "0" : "1"); } catch { /* blocked */ } return !v; });
  const items = NAV.filter(([k]) => k !== "admin" || w?.isAdmin);
  const links = (compact: boolean) => items.map(([k, l, d]) => { const on = path.startsWith(`/app/${k}`); return <Link key={k} href={`/app/${k}`} title={l} aria-current={on ? "page" : undefined} className={`flex min-h-11 items-center gap-3 rounded-2xl px-3 text-sm font-bold transition ${on ? "bg-brand text-ink" : "text-mute hover:bg-white hover:text-ink"} ${compact ? "justify-center" : ""}`}><svg viewBox="0 0 24 24" className="size-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={d} /></svg><span className={compact ? "sr-only" : ""}>{l}</span></Link>; });
  return (
    <div className="flex min-h-svh">
      <aside className={`sticky top-0 hidden h-svh shrink-0 flex-col gap-1 overflow-y-auto border-r border-line bg-cream p-3 transition-[width] md:flex ${slim ? "w-[4.75rem]" : "w-60"}`}>
        <Link href="/" className="mb-3 flex min-h-12 items-center gap-2 px-1 text-lg font-black"><Image src="/logo.png" alt="AGORAND" width={40} height={40} priority />{!slim && "AGORAND"}</Link>
        <nav aria-label="Main" className="flex flex-1 flex-col gap-1">{links(slim)}</nav>
        <XLink compact={slim} />
        <button onClick={toggle} aria-expanded={!slim} className="min-h-11 rounded-2xl text-sm font-bold text-mute hover:bg-white">{slim ? "»" : "« Collapse"}</button>
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex min-h-16 items-center justify-between gap-3 border-b border-line bg-cream/85 px-4 backdrop-blur-lg">
          <Link href="/" className="flex size-11 items-center md:hidden" aria-label="Home"><Image src="/logo.png" alt="" width={36} height={36} priority /></Link>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-xs max-sm:py-1">
            {s?.mode === "paper" && <span className="chip bg-ink text-white">Paper mode</span>}
            {s && !s.audited && <span className="chip">Beta, unaudited</span>}
            <span className="chip hidden sm:inline-flex"><span className={`size-2 rounded-full ${live ? "bg-lime ring-1 ring-ink/30" : "bg-mute/40"}`} />{live ? "Live" : live === null ? "Connecting" : "Reconnecting"}</span>
            {s && <span className="chip num hidden lg:inline-flex">{s.hypeUsd ? `HYPE $${s.hypeUsd.toFixed(2)}` : "Hyperliquid feed down"}</span>}
          </div>
          <WalletButton />
        </header>
        {(error || s?.paused.all || (s?.mode === "live" && (!s.liveReady || !s.indexer.healthy))) && <p role="alert" className="bg-ink px-4 py-2 text-center text-sm text-white">{error ? "The Agorand API is unreachable. Numbers may be missing." : s?.paused.all ? "Agorand is paused by the team." : !s?.liveReady ? `Live trading is unavailable: ${s?.liveError ?? ""}` : "The indexer is behind. Recent trades may be missing."}</p>}
        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pb-28 pt-6 md:pb-12">{children}</main>
      </div>
      <nav aria-label="Mobile" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-line bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
        {items.slice(0, 3).map(([k, l, d]) => <Link key={k} href={`/app/${k}`} aria-current={path.startsWith(`/app/${k}`) ? "page" : undefined} className={`grid min-h-16 place-content-center justify-items-center gap-1 text-xs font-bold ${path.startsWith(`/app/${k}`) ? "text-rust" : "text-mute"}`}><svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><path d={d} /></svg>{l}</Link>)}
        <button onClick={() => setDrawer(true)} aria-haspopup="dialog" className="min-h-16 text-xs font-bold text-mute">☰<br />Menu</button>
      </nav>
      {drawer && <div className="fixed inset-0 z-50 md:hidden"><button aria-label="Close menu" className="absolute inset-0 bg-ink/50" onClick={() => setDrawer(false)} /><div role="dialog" aria-label="Menu" aria-modal className="absolute inset-x-0 bottom-0 max-h-[85svh] overflow-y-auto rounded-t-3xl bg-cream p-4 pb-8"><div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-mute/30" /><nav className="grid grid-cols-2 gap-2">{links(false)}</nav><XLink compact={false} /></div></div>}
    </div>
  );
}
