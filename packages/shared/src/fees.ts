/** Mirrors AgorandHook.sol. Fees are in pips: 1_000_000 = 100%. */
export const PIPS = 1_000_000n;
export const MAX_HOOK_FEE = 500_000;

export interface Curve {
  steps: number[];
  stepSeconds: number;
  baseFee: number;
  volWindow: number;
  volPipsPerTick: number;
  volMaxFee: number;
  driftShareBps: number;
  driftMaxFee: number;
  refMaxAge: number;
}
/** Keep in sync with packages/contracts/script/Defaults.sol. */
export const DEFAULT_CURVE: Curve = {
  steps: [250_000, 200_000, 150_000, 120_000, 90_000, 70_000, 50_000, 40_000, 30_000, 20_000],
  stepSeconds: 60,
  baseFee: 10_000,
  volWindow: 600,
  volPipsPerTick: 10,
  volMaxFee: 50_000,
  driftShareBps: 8_000,
  driftMaxFee: 50_000,
  refMaxAge: 300,
};

export interface FeeState {
  openAt: number;
  volAcc: number;
  volAt: number;
  tick: number;
  refTick: number | null;
  refAt: number;
}
export interface FeeQuote {
  hookFee: number;
  lpFee: number;
  launchFee: number;
  volFee: number;
}

export function launchFeeAt(c: Curve, openAt: number, ts: number): number {
  if (ts < openAt || c.stepSeconds === 0) return c.baseFee;
  return c.steps[Math.floor((ts - openAt) / c.stepSeconds)] ?? c.baseFee;
}
export function decayedVol(c: Curve, s: Pick<FeeState, "volAcc" | "volAt">, ts: number): number {
  const dt = Math.max(0, ts - s.volAt);
  return dt >= c.volWindow ? 0 : Math.floor((s.volAcc * (c.volWindow - dt)) / c.volWindow);
}
export function currentFee(c: Curve, s: FeeState, isBuy: boolean, ts: number): FeeQuote {
  const launchFee = launchFeeAt(c, s.openAt, ts);
  const volFee = ts >= s.openAt ? Math.min(decayedVol(c, s, ts) * c.volPipsPerTick, c.volMaxFee) : 0;
  const hookFee = Math.min(launchFee + volFee, MAX_HOOK_FEE);
  let lpFee = 0;
  if (s.refTick !== null && s.refAt > 0 && ts <= s.refAt + c.refMaxAge) {
    const gap = isBuy ? s.tick - s.refTick : s.refTick - s.tick;
    if (gap > 0) lpFee = Math.min(Math.max(0, Math.floor((gap * 100 * c.driftShareBps) / 10_000) - hookFee), c.driftMaxFee);
  }
  return { hookFee, lpFee, launchFee, volFee };
}

/** Full-range v4 pool with all supply in one position behaves as x*y=k. Exact-in only. */
export interface SwapResult {
  out: bigint;
  hookFee: bigint;
  sniperTax: bigint;
  reserveHype: bigint;
  reserveToken: bigint;
  impactBps: number;
}
export function swapExactIn(x: bigint, y: bigint, isBuy: boolean, amountIn: bigint, f: FeeQuote, baseFee: number): SwapResult {
  if (amountIn <= 0n || x <= 0n || y <= 0n) throw new Error("bad swap input");
  const hf = BigInt(f.hookFee);
  const lp = BigInt(f.lpFee);
  const taxOf = (fee: bigint) => (f.launchFee > baseFee && f.hookFee > 0 ? (fee * BigInt(f.launchFee - baseFee)) / hf : 0n);
  if (isBuy) {
    const hookFee = (amountIn * hf) / PIPS;
    const inPool = amountIn - hookFee;
    const eff = (inPool * (PIPS - lp)) / PIPS;
    const out = (y * eff) / (x + eff);
    return { out, hookFee, sniperTax: taxOf(hookFee), reserveHype: x + inPool, reserveToken: y - out, impactBps: Number((eff * 10_000n) / (x + eff)) };
  }
  const eff = (amountIn * (PIPS - lp)) / PIPS;
  const gross = (x * eff) / (y + eff);
  const hookFee = (gross * hf) / PIPS;
  return { out: gross - hookFee, hookFee, sniperTax: taxOf(hookFee), reserveHype: x - gross, reserveToken: y + amountIn, impactBps: Number((eff * 10_000n) / (y + eff)) };
}

/** Uniswap tick of token-per-HYPE. */
export const tickOf = (x: bigint, y: bigint) => Math.floor(Math.log(Number(y) / Number(x)) / Math.log(1.0001));
export const priceToTick = (hypePerToken: number) => Math.floor(Math.log(1 / hypePerToken) / Math.log(1.0001));
export const priceOf = (x: bigint, y: bigint) => Number(x) / Number(y);
export const sqrtToPrice = (sqrtPriceX96: bigint) => 1 / (Number(sqrtPriceX96) / 2 ** 96) ** 2;

export interface FeeSplit {
  creator: bigint;
  cashback: bigint;
  platform: bigint;
}
/** The three shares always add up to exactly `fee`. Unearned cashback goes to the platform. */
export function splitFee(fee: bigint, creatorBps: number, cashbackBps: number, tierShareBps: number): FeeSplit {
  const creator = (fee * BigInt(creatorBps)) / 10_000n;
  const cashback = (fee * BigInt(cashbackBps) * BigInt(tierShareBps)) / 100_000_000n;
  return { creator, cashback, platform: fee - creator - cashback };
}
/** Pro-rata allocation. Rounding dust goes to the largest commit so the total is exact. */
export function proRata(total: bigint, weights: bigint[]): bigint[] {
  const sum = weights.reduce((a, b) => a + b, 0n);
  if (sum === 0n) return weights.map(() => 0n);
  const out = weights.map((w) => (total * w) / sum);
  const left = total - out.reduce((a, b) => a + b, 0n);
  let big = 0;
  weights.forEach((w, i) => { if (w > (weights[big] ?? 0n)) big = i; });
  if (left > 0n) out[big] = (out[big] ?? 0n) + left;
  return out;
}
