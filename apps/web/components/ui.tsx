"use client";
import type { Status } from "@agorand/shared";
import { ConnectButton, useConnectModal } from "@rainbow-me/rainbowkit";
import Image from "next/image";
import { type ReactNode, useId } from "react";
import { useMe, useStatus } from "@/lib/api";
import { hype } from "@/lib/format";
export const Title = ({ children, sub, right }: { children: ReactNode; sub?: string; right?: ReactNode }) => <div className="mb-6 flex flex-wrap items-end justify-between gap-4"><div><h1 className="text-4xl font-black sm:text-5xl">{children}</h1>{sub && <p className="mt-2 max-w-2xl text-mute">{sub}</p>}</div>{right}</div>;
export const Stat = ({ label, value, note }: { label: string; value: ReactNode; note?: ReactNode }) => <div className="card p-4 sm:p-5"><p className="text-sm text-mute">{label}</p><p className="mt-1 break-words text-xl font-black sm:text-2xl">{value}</p>{note && <p className="mt-1 text-xs text-mute">{note}</p>}</div>;
export const Empty = ({ children }: { children: ReactNode }) => <div className="card grid min-h-40 place-items-center p-8 text-center text-mute">{children}</div>;
export const Down = ({ error, retry }: { error: Error; retry?: () => void }) => <div role="alert" className="card grid min-h-40 place-items-center gap-3 p-8 text-center"><p><b>This data is unavailable.</b><br />{error.message}</p>{retry && <button className="btn-ghost" onClick={retry}>Try again</button>}</div>;
export const Loading = ({ rows = 3 }: { rows?: number }) => <div className="space-y-3" aria-busy="true" aria-label="Loading">{Array.from({ length: rows }, (_, i) => <div key={i} className="skeleton h-24" />)}</div>;
export function Msg({ t }: { t: { note: string | null; error: string | null; ok: string | null } }) {
  if (t.error) return <p role="alert" className="mt-3 rounded-2xl bg-[#ffe3d1] px-4 py-3 text-sm text-ink">{t.error}</p>;
  if (t.ok) return <p role="status" className="mt-3 rounded-2xl bg-lime px-4 py-3 text-sm font-semibold">✓ {t.ok}</p>;
  return t.note ? <p role="status" className="mt-3 text-sm text-mute">{t.note}…</p> : null;
}
export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: (id: string) => ReactNode }) { const id = useId(); return <div><label htmlFor={id} className="mb-1.5 block text-sm font-bold">{label}</label>{children(id)}{(error || hint) && <p className={`mt-1.5 text-xs ${error ? "font-semibold text-rust" : "text-mute"}`}>{error || hint}</p>}</div>; }
export const Amount = ({ id, value, set, unit, label }: { id?: string; value: string; set: (s: string) => void; unit: string; label?: string }) => <div className="relative"><input id={id} aria-label={label} className="field num pr-24 text-lg font-bold" inputMode="decimal" autoComplete="off" placeholder="0.0" value={value} onChange={(e) => { const v = e.target.value.replace(",", "."); if (/^\d*\.?\d{0,18}$/.test(v)) set(v); }} /><span className="pointer-events-none absolute inset-y-0 right-4 grid place-items-center text-sm font-bold text-mute">{unit}</span></div>;
export function Toggle({ label, hint, on, set }: { label: string; hint?: string; on: boolean; set: (b: boolean) => void }) { return <button type="button" role="switch" aria-checked={on} onClick={() => set(!on)} className="flex min-h-14 w-full items-center justify-between gap-4 text-left"><span><b className="block text-sm">{label}</b>{hint && <span className="text-xs text-mute">{hint}</span>}</span><span className={`relative h-7 w-12 shrink-0 rounded-full transition ${on ? "bg-brand" : "bg-mute/30"}`}><span className={`absolute top-1 size-5 rounded-full bg-white shadow transition-all ${on ? "left-6" : "left-1"}`} /></span></button>; }
export const Tabs = <T extends string,>({ items, value, set }: { items: readonly (readonly [T, string])[]; value: T; set: (t: T) => void }) => <div role="tablist" className="flex gap-1 overflow-x-auto rounded-2xl border border-line bg-white p-1">{items.map(([k, l]) => <button key={k} role="tab" aria-selected={k === value} onClick={() => set(k)} className={`min-h-11 whitespace-nowrap rounded-xl px-4 text-sm font-bold transition ${k === value ? "bg-ink text-white" : "text-mute hover:text-ink"}`}>{l}</button>)}</div>;
export const TokenImg = ({ src, size = 48, alt = "" }: { src: string; size?: number; alt?: string }) => src ? <Image src={src} alt={alt} width={size} height={size} unoptimized={src.startsWith("/api/")} className="shrink-0 rounded-2xl bg-line object-cover" style={{ width: size, height: size }} /> : <span className="grid shrink-0 place-items-center rounded-2xl bg-line font-black text-mute" style={{ width: size, height: size }}>?</span>;
/** Explorer link, or plain text when no explorer is configured or the hash is from paper mode. */
export function Proof({ status, kind, id, children }: { status?: Status; kind: "tx" | "address" | "token"; id: string; children: ReactNode }) { return status?.explorer && status.mode === "live" ? <a className="underline decoration-brand decoration-2 underline-offset-4" target="_blank" rel="noreferrer" href={`${status.explorer.replace(/\/$/, "")}/${kind}/${id}`}>{children}</a> : <span title={id}>{children}</span>; }
export function SignInGate({ children, text = "Connect your wallet to continue." }: { children: ReactNode; text?: string }) {
  const me = useMe();
  if (me.isPending) return <Loading rows={1} />;
  return me.data?.address ? <>{children}</> : <div className="card grid place-items-center gap-4 p-8 text-center"><p className="text-mute">{text}</p><WalletButton /></div>;
}
export function WalletButton() {
  const { openConnectModal } = useConnectModal();
  const { data: s } = useStatus();
  return <ConnectButton.Custom>{({ account, chain, mounted, authenticationStatus, openAccountModal, openChainModal }) => {
    if (!mounted || authenticationStatus === "loading") return <span className="btn-brand invisible" aria-hidden>Connect wallet</span>;
    if (!account || !chain) return <button className="btn-brand shrink-0 whitespace-nowrap max-sm:px-4 max-sm:text-sm" onClick={() => openConnectModal?.()}>Connect wallet</button>;
    if (chain.unsupported) return <button className="btn-ink shrink-0 whitespace-nowrap max-sm:px-4 max-sm:text-sm" onClick={openChainModal}>Switch to Elysium</button>;
    if (authenticationStatus !== "authenticated") return <button className="btn-brand shrink-0 whitespace-nowrap max-sm:px-4 max-sm:text-sm" onClick={() => openConnectModal?.()}>Sign in</button>;
    return <button className="btn-ghost shrink-0 whitespace-nowrap max-sm:px-4 max-sm:text-sm" data-testid="account" onClick={openAccountModal}><span className="size-2.5 rounded-full bg-lime ring-1 ring-ink/30" />{account.displayName}<span className="sr-only">signed in{s ? `, ${s.mode} mode` : ""}</span></button>;
  }}</ConnectButton.Custom>;
}
export const Split = ({ rows }: { rows: [string, ReactNode][] }) => <dl className="space-y-2 text-sm">{rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4"><dt className="text-mute">{k}</dt><dd className="num text-right font-semibold">{v}</dd></div>)}</dl>;
export const H = ({ wei }: { wei: string | bigint | null | undefined }) => <span className="num">{hype(wei)}</span>;
