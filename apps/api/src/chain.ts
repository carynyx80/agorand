import type { FeeQuote } from "@agorand/shared";
import type { OutboundTx, Token } from "@prisma/client";
export interface Quote { out: bigint; fee: FeeQuote; impactBps: number; hookFee: bigint | null }
export interface Chain {
  mode: "paper" | "live";
  /** Null when ready to move money, otherwise the reason it is not. */
  ready(): Promise<string | null>;
  quote(t: Token, isBuy: boolean, amountIn: bigint): Promise<Quote>;
  /** Swap from the company wallet. Same key = same swap, never a second one. */
  companySwap(o: { key: string; token: Token; isBuy: boolean; amountIn: bigint; minOut: bigint; account: string }): Promise<{ ok: true; out: bigint } | { ok: false; error: string }>;
  payoutTarget(asset: string, to: string, amount: bigint): { to: string; data?: string; value?: bigint };
  /** One step of the single-flight sender. Returns true when it did something. */
  senderTick(): Promise<boolean>;
  balance(asset: string, address: string, block?: bigint): Promise<bigint>;
  agorandBalance(a: string): Promise<bigint>;
  /** Block that ledger and wallet are compared at. Null in paper mode (always now). */
  reconBlock(): Promise<bigint | null>;
  setReference(items: { token: Token; tick: number }[]): Promise<void>;
  deposit(address: string, txHash: string): Promise<{ amount: bigint; block: bigint }>;
}
export const feeState = (t: Token) => ({ openAt: Math.floor((t.openAt?.getTime() ?? 0) / 1000), volAcc: t.volAcc, volAt: t.volAt, tick: t.tick, refTick: t.refTick, refAt: t.refAt });
export type { OutboundTx };
