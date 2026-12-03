import { type Curve, currentFee, HYPE, priceOf, SUPPLY, swapExactIn, tickOf, V4, type Settings } from "@agorand/shared";
import type { Token } from "@prisma/client";
import { getAddress, keccak256, parseEther, toHex } from "viem";
import type { Chain } from "./chain";
import { feeState } from "./chain";
import { atomic, big, db, dec, lock, type Tx, UserError } from "./db";
import type { Env } from "./env";
import { ingestLaunch, ingestSwap } from "./ingest";
import { enqueue, fail, finalize, fillOut, metaOf, type SwapFill } from "./outbound";

const now = () => Math.floor(Date.now() / 1000);
const hashOf = (s: string) => keccak256(toHex(`paper:${s}`));
export const PAPER_FAUCET = parseEther("1000");

/** Simulated chain. PaperBalance plays the role of on-chain state, separate from the ledger, so reconciliation is real. */
export class PaperChain implements Chain {
  mode = "paper" as const;
  private chainLock: Promise<unknown> = Promise.resolve();
  constructor(private env: Env) {}
  private serial<T>(f: () => Promise<T>): Promise<T> {
    const p = this.chainLock.then(f, f);
    this.chainLock = p.catch(() => undefined);
    return p;
  }
  ready = async () => null;
  reconBlock = async () => null;
  async balance(asset: string, address: string) {
    return big((await db.paperBalance.findUnique({ where: { address_asset: { address, asset } } }))?.amount);
  }
  agorandBalance = (a: string) => (this.env.TOKEN_ADDRESS ? this.balance(this.env.TOKEN_ADDRESS, a) : Promise.resolve(0n));
  async faucet(address: string) {
    await db.paperBalance.createMany({ data: [{ address, asset: HYPE, amount: dec(PAPER_FAUCET) }], skipDuplicates: true });
  }
  private async add(tx: Tx, address: string, asset: string, d: bigint) {
    await lock(tx, `paper:${address}:${asset}`);
    const r = await tx.paperBalance.upsert({ where: { address_asset: { address, asset } }, create: { address, asset, amount: dec(d) }, update: { amount: { increment: dec(d) } } });
    if (big(r.amount) < 0n) throw new UserError(`Not enough paper ${asset === HYPE ? "HYPE" : "tokens"}`, 402);
  }
  async quote(t: Token, isBuy: boolean, amountIn: bigint) {
    const fee = currentFee(t.curve as unknown as Curve, feeState(t), isBuy, now());
    const r = swapExactIn(big(t.reserveHype), big(t.reserveToken), isBuy, amountIn, fee, (t.curve as unknown as Curve).baseFee);
    return { out: r.out, fee, impactBps: r.impactBps, hookFee: r.hookFee };
  }
  swap(o: { key: string; tokenId: string; trader: string; isBuy: boolean; amountIn: bigint; minOut: bigint }, operator = false): Promise<SwapFill & { txHash: string }> {
    return this.serial(async () => {
      const txHash = hashOf(`swap:${o.key}`);
      const old = await db.swap.findFirst({ where: { txHash } });
      if (old) return { hypeGross: big(old.hypeGross), hookFee: big(old.hookFee), tokenAmount: big(old.tokenAmount), txHash };
      const t = await db.token.findUniqueOrThrow({ where: { id: o.tokenId } });
      const ts = now();
      if (!operator && t.openAt && Date.now() < t.openAt.getTime()) throw new UserError("Private first-buy window is still open. Public trading starts when it ends.", 423);
      const c = t.curve as unknown as Curve;
      const fee = currentFee(c, feeState(t), o.isBuy, ts);
      const r = swapExactIn(big(t.reserveHype), big(t.reserveToken), o.isBuy, o.amountIn, fee, c.baseFee);
      if (r.out < o.minOut || r.out === 0n) throw new UserError("Price moved beyond your slippage limit", 409);
      const hypeGross = o.isBuy ? o.amountIn : r.out + r.hookFee;
      const tokenAmount = o.isBuy ? r.out : o.amountIn;
      const asset = t.address ?? "";
      const blockNumber = BigInt(Date.now());
      const pool = this.env.V4_POOL_MANAGER;
      await ingestSwap(t.id, {
        txHash, logIndex: 1, blockNumber, blockHash: "paper", ts, trader: o.trader, isBuy: o.isBuy, hypeGross, tokenAmount, hookFee: r.hookFee, sniperTax: r.sniperTax, hookFeePips: fee.hookFee, lpFeePips: fee.lpFee,
        priceHype: priceOf(r.reserveHype, r.reserveToken), tick: tickOf(r.reserveHype, r.reserveToken), reserves: { hype: r.reserveHype, token: r.reserveToken },
      }, this.env.COMPANY_WALLET_ADDRESS, (a) => this.agorandBalance(a), async (tx) => {
        await this.add(tx, o.trader, HYPE, o.isBuy ? -o.amountIn : r.out);
        await this.add(tx, o.trader, asset, o.isBuy ? r.out : -o.amountIn);
        await this.add(tx, this.env.COMPANY_WALLET_ADDRESS, HYPE, r.hookFee);
        await tx.transfer.create({ data: { tokenId: t.id, from: o.isBuy ? pool : o.trader, to: o.isBuy ? o.trader : pool, amount: dec(tokenAmount), txHash, logIndex: 0, blockNumber, blockHash: "paper" } });
      });
      return { hypeGross, hookFee: r.hookFee, tokenAmount, txHash };
    });
  }
  async launch(t: Token, s: Settings) {
    return this.serial(async () => {
      if (t.status === "LIVE") return t;
      const fee = BigInt(s.launchFeeWei);
      const hype = big(t.hypeLiquidity);
      const ts = now();
      const txHash = hashOf(`launch:${t.launchKey}`);
      const address = getAddress(`0x${hashOf(`token:${t.launchKey}`).slice(26)}`).toLowerCase();
      const blockNumber = BigInt(Date.now());
      await atomic(async (tx) => {
        await lock(tx, `paperlaunch:${t.id}`);
        if (await tx.transfer.findFirst({ where: { tokenId: t.id } })) return;
        await this.add(tx, t.creator, HYPE, -(hype + fee));
        await this.add(tx, this.env.COMPANY_WALLET_ADDRESS, HYPE, fee);
        await tx.transfer.create({ data: { tokenId: t.id, from: "0x0000000000000000000000000000000000000000", to: this.env.V4_POOL_MANAGER, amount: dec(SUPPLY), txHash, logIndex: 0, blockNumber, blockHash: "paper" } });
      });
      const openAt = ts + t.privateMinutes * 60;
      return ingestLaunch({ launchKey: t.launchKey, address, creator: t.creator, poolId: hashOf(`pool:${t.launchKey}`), positionId: `paper-${t.id.slice(0, 8)}`, hypeLiquidity: hype, launchFee: fee, openAt, ts, txHash, blockNumber, curve: s.curve, name: t.name, symbol: t.symbol });
    });
  }
  async companySwap(o: { key: string; token: Token; isBuy: boolean; amountIn: bigint; minOut: bigint; account: string }) {
    const row = await enqueue(db, { key: o.key, to: V4.universalRouter, value: o.isBuy ? o.amountIn : 0n, meta: { kind: "SWAP", account: o.account, asset: o.token.address ?? "", isBuy: o.isBuy, poolId: o.token.poolId ?? "" } });
    if (row.status === "FAILED") return { ok: false as const, error: row.error ?? "failed" };
    try {
      const f = await this.swap({ key: o.key, tokenId: o.token.id, trader: this.env.COMPANY_WALLET_ADDRESS, isBuy: o.isBuy, amountIn: o.amountIn, minOut: o.minOut }, true);
      await atomic((tx) => finalize(tx, row, { txHash: f.txHash, block: BigInt(Date.now()), gas: 0n, fill: f }));
      return { ok: true as const, out: fillOut(f, o.isBuy) };
    } catch (e) {
      if (!(e instanceof UserError)) throw e;
      await atomic((tx) => fail(tx, row, { error: e.message }));
      return { ok: false as const, error: e.message };
    }
  }
  payoutTarget = (_asset: string, to: string, amount: bigint) => ({ to, value: amount });
  async senderTick() {
    return this.serial(async () => {
      const row = await db.outboundTx.findFirst({ where: { status: "QUEUED", kind: "PAYOUT" }, orderBy: { createdAt: "asc" } });
      const m = row && metaOf(row);
      if (!row || m?.kind !== "PAYOUT") return false;
      const p = await db.payout.findUniqueOrThrow({ where: { id: m.payoutId } });
      await atomic(async (tx) => {
        await lock(tx, `out:${row.id}`);
        const cur = await tx.outboundTx.findUniqueOrThrow({ where: { id: row.id } });
        if (cur.status !== "QUEUED") return;
        await this.add(tx, this.env.COMPANY_WALLET_ADDRESS, p.asset, -big(p.amount));
        await this.add(tx, p.to, p.asset, big(p.amount));
        const t = p.asset === HYPE ? null : await tx.token.findUnique({ where: { address: p.asset } });
        if (t) await tx.transfer.create({ data: { tokenId: t.id, from: this.env.COMPANY_WALLET_ADDRESS, to: p.to, amount: p.amount, txHash: hashOf(row.id), logIndex: 0, blockNumber: BigInt(Date.now()), blockHash: "paper" } });
        await finalize(tx, cur, { txHash: hashOf(row.id), block: BigInt(Date.now()), gas: 0n });
      });
      return true;
    });
  }
  async setReference(items: { token: Token; tick: number }[]) {
    for (const i of items) await db.token.update({ where: { id: i.token.id }, data: { refTick: i.tick, refAt: now() } });
  }
  async deposit(): Promise<{ amount: bigint; block: bigint }> { throw new UserError("Use the paper deposit in paper mode"); }
  /** Paper deposit: moves paper HYPE from the user's simulated wallet into the simulated company wallet. */
  async paperDeposit(address: string, key: string, amount: bigint, credit: (tx: Tx, txHash: string, block: bigint) => Promise<boolean>) {
    const txHash = hashOf(`deposit:${address}:${key}`);
    return this.serial(() => atomic(async (tx) => {
      if (!(await credit(tx, txHash, BigInt(Date.now())))) return;
      await this.add(tx, address, HYPE, -amount);
      await this.add(tx, this.env.COMPANY_WALLET_ADDRESS, HYPE, amount);
    }));
  }
}
