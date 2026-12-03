import { defineChain } from "viem";

export const ELYSIUM_ID = 99901;
export const ELYSIUM_RPC = "https://rpc.elysium.kinetiq.xyz";
export const makeElysium = (rpc: string = ELYSIUM_RPC, explorer?: string) =>
  defineChain({
    id: ELYSIUM_ID,
    name: "Elysium",
    nativeCurrency: { name: "HYPE", symbol: "HYPE", decimals: 18 },
    rpcUrls: { default: { http: [rpc] } },
    ...(explorer ? { blockExplorers: { default: { name: "Explorer", url: explorer } } } : {}),
    contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
  });

/** Uniswap's official Elysium deployment (Uniswap/sdks PR 782), re-checked on-chain at boot in live mode. */
export const V4 = {
  poolManager: "0xE2e105d3F7209A9DA11f83cCf3E7398a753823F1",
  positionManager: "0x1d1C51b9d07fD27d36412A2b66CC23D19Eb3E518",
  stateView: "0x27eD73aE0652fdCf71d6793412A7525f32bE9dfE",
  quoter: "0x379F556c5a748BD7Cc9baF0F7A344094Ac1814f5",
  universalRouter: "0xA13f7611115752DEB2B13813BDDE16A5073e4b45",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
  whype: "0xbA876237B0F021A6c6D852d6c26E107997cC5E81",
} as const;

export const COMPANY_WALLET = "0x26dD8A03e2D934Bce42f61950a54afF4566A0Ef7";
export const SUPPLY = 1_000_000_000n * 10n ** 18n;
export const WAD = 10n ** 18n;
export const HYPE = "HYPE";
export const INDEX_SHARE = "AGX";
export const STREAM_DAYS = [7, 30, 90] as const;

/** Cashback share of the cashback pool by $AGORAND holdings (whole tokens). */
export const CASHBACK_TIERS = [
  { name: "Base", min: 0, shareBps: 2500 },
  { name: "Bronze", min: 10_000, shareBps: 4000 },
  { name: "Silver", min: 100_000, shareBps: 6000 },
  { name: "Gold", min: 1_000_000, shareBps: 8000 },
  { name: "Lemon", min: 5_000_000, shareBps: 10000 },
] as const;
export function cashbackTier(balanceWei: bigint) {
  return [...CASHBACK_TIERS].reverse().find((t) => balanceWei >= BigInt(t.min) * WAD) ?? CASHBACK_TIERS[0];
}
