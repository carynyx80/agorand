import { formatUnits, parseUnits } from "viem";
const sub = "₀₁₂₃₄₅₆₇₈₉";
export function num(n: number | null | undefined, digits = 2): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return "–";
  const a = Math.abs(n);
  if (a === 0) return "0";
  if (a >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(1)}K`;
  if (a >= 1) return n.toLocaleString("en-US", { maximumFractionDigits: digits });
  if (a >= 0.001) return n.toFixed(4).replace(/0+$/, "");
  const z = -Math.floor(Math.log10(a)) - 1;
  return `${n < 0 ? "-" : ""}0.0${[...String(z)].map((c) => sub[Number(c)]).join("")}${Math.round(a * 10 ** (z + 4)).toString().replace(/0+$/, "")}`;
}
export const fromWei = (w: string | bigint | null | undefined) => (w === null || w === undefined ? null : Number(formatUnits(BigInt(w), 18)));
export const hype = (w: string | bigint | null | undefined) => { const n = fromWei(w); return n === null ? "–" : `${num(n, 3)} HYPE`; };
export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const pips = (p: number) => `${(p / 10_000).toFixed(p % 10_000 ? 2 : 0)}%`;
export function toWei(s: string): bigint | null { try { if (!/^\d*\.?\d{0,18}$/.test(s) || !s || s === ".") return null; const v = parseUnits(s, 18); return v > 0n ? v : null; } catch { return null; } }
export function ago(t: number, now: number) { const s = Math.max(0, Math.floor((now - t) / 1000)); return s < 60 ? `${s}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`; }
export function left(t: number, now: number) { const s = Math.max(0, Math.floor((t - now) / 1000)); return s >= 86400 ? `${Math.floor(s / 86400)}d ${Math.floor((s % 86400) / 3600)}h` : s >= 3600 ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; }
