import type { Curve, FeeQuote } from "./fees";
/** All `...Wei` fields are decimal strings. */
export interface Status {
  mode: "paper" | "live"; liveReady: boolean; liveError: string | null; audited: boolean; chainId: number; explorer: string | null;
  companyWallet: string; contracts: { factory: string | null; hook: string | null; locker: string | null; universalRouter: string };
  token: string | null; hypeUsd: number | null; hypeUsdAt: number | null; paused: { all: boolean; launches: boolean; payouts: boolean; index: boolean; private: boolean; streams: boolean };
  launchFeeWei: string; creatorBps: number; cashbackBps: number; curve: Curve; privateCaps: { maxPerWalletHype: number; maxTotalHype: number };
  indexer: { block: number | null; lagBlocks: number | null; healthy: boolean };
}
export interface TokenDto {
  id: string; address: string; name: string; symbol: string; description: string; imageUrl: string; x: string | null; telegram: string | null; website: string | null;
  creator: string; launchedAt: number; openAt: number; priceHype: number; mcapHype: number; liquidityHype: number; volume24h: number; trades24h: number; change24h: number | null;
  holders: number; sniperTaxWei: string; sniperShare: number; flagged: boolean; privateMinutes: number; txHash: string | null; positionId: string | null; poolId: string | null;
}
export interface TokenDetail extends TokenDto { curve: Curve; fee: { buy: FeeQuote; sell: FeeQuote }; locker: string | null; refStale: boolean; refPriceHype: number | null }
export interface TradeDto { id: string; ts: number; trader: string; isBuy: boolean; hypeWei: string; tokenWei: string; feePips: number; sniperTaxWei: string; priceHype: number; txHash: string; symbol?: string; token?: string }
export interface Candle { t: number; o: number; h: number; l: number; c: number; v: number }
export interface HolderDto { address: string; amountWei: string; pct: number; label: string | null }
export interface QuoteDto { outWei: string; hookFeePips: number; lpFeePips: number; launchFeePips: number; impactBps: number; hookFeeWei: string | null }
export interface LaunchDto { id: string; launchKey: string; status: "DRAFT" | "SUBMITTED" | "LIVE" | "FAILED"; address: string | null; txHash: string | null; poolId: string | null; positionId: string | null; error: string | null; launchFeeWei: string; symbol: string; name: string; steps: { deployed: boolean; pool: boolean; liquidity: boolean; locked: boolean } }
export interface StreamDto { id: string; token: string; symbol: string; imageUrl: string; seller: string; kind: "FIXED" | "AUCTION"; days: number; priceWei: string; status: "OPEN" | "SOLD" | "CANCELLED" | "EXPIRED"; highBidWei: string | null; highBidder: string | null; auctionEndsAt: number | null; rightStart: number | null; rightEnd: number | null; owner: string | null; fees7dWei: string; estPeriodWei: string | null; estYieldPct: number | null; historyDays: number; earnedWei: string }
export interface IndexDto { navWei: string; sharePriceWei: string; totalSharesWei: string; cashWei: string; holdings: { token: string; symbol: string; imageUrl: string; valueWei: string; weightPct: number; targetPct: number }[]; nav: { t: number; v: number }[]; rebalances: { id: string; ts: number; note: string; trades: number }[]; my: { sharesWei: string; valueWei: string; pending: number } | null; ops: { id: string; kind: string; status: string; amountWei: string; ts: number }[] }
export interface PrivateDto { tokenId: string; token: string; symbol: string; name: string; imageUrl: string; closesAt: number; openAt: number; status: "OPEN" | "EXECUTING" | "FILLED" | "REFUNDED"; totalWei: string; commits: number; capPerWalletHype: number; capTotalHype: number; my: { amountWei: string; tokensWei: string; refundWei: string; status: string } | null }
export interface WalletDto { address: string; isAdmin: boolean; hypeWei: string | null; balanceWei: string; cashbackWei: string; streamWei: string; sharesWei: string; tier: string; tierShareBps: number; agorandWei: string | null }
export interface PayoutDto { id: string; kind: string; asset: string; amountWei: string; status: string; txHash: string | null; ts: number; to: string; error: string | null }
export interface ProfileDto { address: string; created: TokenDto[]; holdings: { token: TokenDto; amountWei: string; valueHype: number }[]; cashbackEarnedWei: string; streamsOwned: StreamDto[]; streamsSold: StreamDto[]; sharesWei: string; trades: number; volumeHype: number; payouts: PayoutDto[] }
export interface StatsDto { mode: "paper" | "live"; tokens: number; volumeWei: string; sniperTaxWei: string; creatorPaidWei: string; cashbackWei: string; recent: { symbol: string; address: string; launchedAt: number; sniperTaxWei: string }[] }
export interface LeaderDto { address: string; volumeHype: number; trades: number; cashbackWei: string }
export interface ReconDto { asset: string; onchainWei: string; ledgerWei: string; driftWei: string; ok: boolean; ts: number; block: number | null }
export interface AdminDto { recon: ReconDto[]; payouts: PayoutDto[]; alerts: { id: string; level: string; message: string; ts: number }[]; sender: { queued: number; inflight: number; lastConfirmed: number | null; stuck: boolean }; accounts: { account: string; asset: string; balanceWei: string }[] }
export type WsEvent = { type: "swap"; token: string; trade: TradeDto } | { type: "launch"; token: TokenDto } | { type: "status"; hypeUsd: number | null } | { type: "update"; topic: "index" | "streams" | "private" | "payouts" };
