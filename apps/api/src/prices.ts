/** Hyperliquid mid prices. Stale data is reported as null, never reused as if it were fresh. */
let mids: Record<string, string> = {};
let at = 0;
export async function pollPrices() {
  const r = await fetch("https://api.hyperliquid.xyz/info", { method: "POST", headers: { "content-type": "application/json" }, body: '{"type":"allMids"}', signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`Hyperliquid ${r.status}`);
  const j = (await r.json()) as Record<string, string>;
  if (!(Number(j.HYPE) > 0)) throw new Error("Hyperliquid returned no HYPE price");
  mids = j;
  at = Date.now();
}
const fresh = () => Date.now() - at < 60_000;
export const hypeUsd = () => (fresh() ? Number(mids.HYPE) : null);
export const hypeUsdAt = () => (at ? at : null);
export const midUsd = (m: string) => (fresh() && Number(mids[m]) > 0 ? Number(mids[m]) : null);
