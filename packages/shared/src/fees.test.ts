import { describe, expect, it } from "vitest";
import { currentFee, DEFAULT_CURVE as C, launchFeeAt, proRata, splitFee, swapExactIn, type FeeState } from "./fees";
const s: FeeState = { openAt: 1000, volAcc: 0, volAt: 0, tick: 100, refTick: null, refAt: 0 };
describe("fees", () => {
  it("steps from 25% to 1%", () => {
    expect(launchFeeAt(C, 1000, 1000)).toBe(250_000);
    expect(launchFeeAt(C, 1000, 1059)).toBe(250_000);
    expect(launchFeeAt(C, 1000, 1060)).toBe(200_000);
    expect(launchFeeAt(C, 1000, 1600)).toBe(10_000);
    expect(launchFeeAt(C, 1000, 900)).toBe(10_000);
  });
  it("volatility adds and decays, drift taxes only the closing side and goes stale", () => {
    expect(currentFee(C, { ...s, volAcc: 1000, volAt: 5000 }, true, 5000).hookFee).toBe(20_000);
    expect(currentFee(C, { ...s, volAcc: 1000, volAt: 5000 }, true, 5600).hookFee).toBe(10_000);
    const d = { ...s, tick: 600, refTick: 100, refAt: 5000 };
    expect(currentFee(C, d, true, 5000).lpFee).toBe(30_000);
    expect(currentFee(C, d, false, 5000).lpFee).toBe(0);
    expect(currentFee(C, d, true, 5301).lpFee).toBe(0);
  });
  it("sniper loses money on an instant round trip", () => {
    const f = currentFee(C, s, true, 1000);
    const b = swapExactIn(10n ** 19n, 10n ** 27n, true, 10n ** 18n, f, C.baseFee);
    const r = swapExactIn(b.reserveHype, b.reserveToken, false, b.out, f, C.baseFee);
    expect(Number(r.out) / 1e18).toBeLessThan(0.57);
    expect(b.hookFee).toBe(25n * 10n ** 16n);
    expect(b.sniperTax).toBe(24n * 10n ** 16n);
  });
  it("splits are exact for awkward amounts", () => {
    for (const fee of [1n, 7n, 999n, 12345678901234567n]) {
      const x = splitFee(fee, 4000, 2000, 2500);
      expect(x.creator + x.cashback + x.platform).toBe(fee);
      expect(x.platform >= 0n).toBe(true);
    }
    expect(proRata(100n, [1n, 1n, 1n]).reduce((a, b) => a + b)).toBe(100n);
    expect(proRata(10n, [0n, 0n])).toEqual([0n, 0n]);
  });
});
