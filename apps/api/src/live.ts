import { type Curve, currentFee, encodeSwap, erc20Abi, factoryAbi, hookAbi, HYPE, makeElysium, permit2Abi, poolKeyOf, posmAbi, quoterAbi, sqrtToPrice, stateViewAbi, V4 } from "@agorand/shared";
import type { OutboundTx, Token } from "@prisma/client";
import { type Address, BaseError, createPublicClient, encodeFunctionData, ExecutionRevertedError, type Hex, http, InsufficientFundsError, isAddressEqual, keccak256, maxUint160, maxUint256, parseEventLogs, type TransactionReceipt } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import type { Chain } from "./chain";
import { feeState } from "./chain";
import { atomic, big, db, dec, json, lock, UserError } from "./db";
import type { Env } from "./env";
import { A, owed } from "./ledger";
import { alert } from "./settings";
import { enqueue, fail, finalize, fillOut, metaOf, type SwapFill, waitFor } from "./outbound";

const addr = (s: string) => s as Address;
export const makeClient = (env: Env) => createPublicClient({ chain: makeElysium(env.ELYSIUM_RPC_URL, env.ELYSIUM_EXPLORER_URL), transport: http(env.ELYSIUM_RPC_URL, { retryCount: 3, timeout: 15_000 }), batch: { multicall: true } });

/** Calls every contract we depend on. Returns a reason string when live mode must not run. */
export async function verifyContracts(env: Env): Promise<string | null> {
  const c = makeClient(env);
  const need = (k: "FACTORY_ADDRESS" | "HOOK_ADDRESS" | "LOCKER_ADDRESS") => { const v = env[k]; if (!v) throw new Error(`${k} is not set`); return v; };
  try {
    if ((await c.getChainId()) !== 99901) return "RPC is not Elysium mainnet (99901)";
    const pm = env.V4_POOL_MANAGER;
    if (!isAddressEqual(await c.readContract({ address: env.V4_POSITION_MANAGER, abi: posmAbi, functionName: "poolManager" }), pm)) return "PositionManager points at a different PoolManager";
    if (!isAddressEqual(await c.readContract({ address: V4.stateView, abi: stateViewAbi, functionName: "poolManager" }), pm)) return "StateView points at a different PoolManager";
    for (const a of [pm, V4.universalRouter, V4.permit2, V4.quoter, env.WHYPE_ADDRESS]) if (!(await c.getCode({ address: addr(a) }))) return `No contract at ${a}`;
    const [factory, hook, locker] = [need("FACTORY_ADDRESS"), need("HOOK_ADDRESS"), need("LOCKER_ADDRESS")];
    const [fh, fl, hf, op, rec] = await Promise.all([
      c.readContract({ address: factory, abi: factoryAbi, functionName: "hook" }), c.readContract({ address: factory, abi: factoryAbi, functionName: "locker" }),
      c.readContract({ address: hook, abi: hookAbi, functionName: "factory" }), c.readContract({ address: hook, abi: hookAbi, functionName: "operator" }), c.readContract({ address: hook, abi: hookAbi, functionName: "feeRecipient" }),
    ]);
    if (!isAddressEqual(fh, hook) || !isAddressEqual(fl, locker) || !isAddressEqual(hf, factory)) return "Factory, hook and locker do not point at each other";
    if (!isAddressEqual(op, env.COMPANY_WALLET_ADDRESS) || !isAddressEqual(rec, env.COMPANY_WALLET_ADDRESS)) return "Hook operator or fee recipient is not the company wallet";
    const k = env.COMPANY_WALLET_PRIVATE_KEY;
    if (!k || !isAddressEqual(privateKeyToAccount((k.startsWith("0x") ? k : `0x${k}`) as Hex).address, env.COMPANY_WALLET_ADDRESS)) return "COMPANY_WALLET_PRIVATE_KEY does not match COMPANY_WALLET_ADDRESS";
    return null;
  } catch (e) {
    return `Contract check failed: ${e instanceof BaseError ? e.shortMessage : e instanceof Error ? e.message : "unknown error"}`;
  }
}

export class LiveChain implements Chain {
  mode = "live" as const;
  client;
  private account;
  private hook: Address;
  private readyCache: { at: number; v: string | null } = { at: 0, v: "Not checked yet" };
  constructor(private env: Env) {
    this.client = makeClient(env);
    const k = env.COMPANY_WALLET_PRIVATE_KEY ?? "";
    this.account = privateKeyToAccount((k.startsWith("0x") ? k : `0x${k}`) as Hex);
    this.hook = env.HOOK_ADDRESS as Address;
  }
  async ready() {
    if (Date.now() - this.readyCache.at > 60_000) this.readyCache = { at: Date.now(), v: await verifyContracts(this.env) };
    return this.readyCache.v;
  }
  async balance(asset: string, address: string, block?: bigint) {
    const at = block === undefined ? {} : { blockNumber: block };
    return asset === HYPE ? this.client.getBalance({ address: addr(address), ...at }) : this.client.readContract({ address: addr(asset), abi: erc20Abi, functionName: "balanceOf", args: [addr(address)], ...at });
  }
  private tierCache = new Map<string, { at: number; v: bigint }>();
  async agorandBalance(a: string) {
    if (!this.env.TOKEN_ADDRESS) return 0n;
    const c = this.tierCache.get(a);
    if (c && Date.now() - c.at < 60_000) return c.v;
    const v = await this.balance(this.env.TOKEN_ADDRESS, a);
    if (this.tierCache.size > 20_000) this.tierCache.clear();
    this.tierCache.set(a, { at: Date.now(), v });
    return v;
  }
  async reconBlock() {
    const c = await db.setting.findUnique({ where: { key: "cursor" } });
    return c ? BigInt((c.value as { block: string }).block) : null;
  }
  async quote(t: Token, isBuy: boolean, amountIn: bigint) {
    const fee = currentFee(t.curve as unknown as Curve, feeState(t), isBuy, Math.floor(Date.now() / 1000));
    const poolId = t.poolId as Hex;
    try {
      const [q, f, s] = await Promise.all([
        this.client.simulateContract({ address: V4.quoter, abi: quoterAbi, functionName: "quoteExactInputSingle", args: [{ poolKey: poolKeyOf(addr(t.address ?? ""), this.hook), zeroForOne: isBuy, exactAmount: amountIn, hookData: "0x" }] }),
        this.client.readContract({ address: this.hook, abi: hookAbi, functionName: "currentFee", args: [poolId, isBuy] }),
        this.client.readContract({ address: V4.stateView, abi: stateViewAbi, functionName: "getSlot0", args: [poolId] }),
      ]);
      const out = q.result[0];
      const spot = sqrtToPrice(s[0]);
      const net = Number(amountIn) * (1 - (isBuy ? f[0] : 0) / 1e6) * (1 - f[1] / 1e6);
      const ideal = isBuy ? net / spot : net * spot * (1 - f[0] / 1e6);
      return { out, fee: { ...fee, hookFee: f[0], lpFee: f[1], launchFee: f[2] }, impactBps: Math.max(0, Math.round((1 - Number(out) / ideal) * 10_000)), hookFee: isBuy ? (amountIn * BigInt(f[0])) / 1_000_000n : (out * BigInt(f[0])) / BigInt(1_000_000 - f[0]) };
    } catch (e) {
      if (t.openAt && t.openAt.getTime() > Date.now()) throw new UserError("Private first-buy window is still open. Public trading starts when it ends.", 423);
      throw new UserError(`Quote failed: ${e instanceof BaseError ? e.shortMessage : "RPC error"}`, 502);
    }
  }
  private async plain(key: string, to: string, data: Hex) {
    const row = await waitFor((await enqueue(db, { key, to, data, meta: { kind: "PLAIN" } })).id);
    if (row.status !== "CONFIRMED") throw new Error(`${key} failed: ${row.error ?? ""}`);
  }
  async companySwap(o: { key: string; token: Token; isBuy: boolean; amountIn: bigint; minOut: bigint; account: string }) {
    const token = addr(o.token.address ?? "");
    let row = await db.outboundTx.findUnique({ where: { key: o.key } });
    if (!row) {
      if (!o.isBuy) {
        await this.plain(`approve:${token}`, token, encodeFunctionData({ abi: erc20Abi, functionName: "approve", args: [V4.permit2, maxUint256] }));
        await this.plain(`permit2:${token}`, V4.permit2, encodeFunctionData({ abi: permit2Abi, functionName: "approve", args: [token, V4.universalRouter, maxUint160, 281474976710655] }));
      }
      const s = encodeSwap({ token, hook: this.hook, isBuy: o.isBuy, amountIn: o.amountIn, minOut: o.minOut, deadline: BigInt(Math.floor(Date.now() / 1000) + 600) });
      row = await enqueue(db, { key: o.key, to: V4.universalRouter, data: s.data, value: s.value, meta: { kind: "SWAP", account: o.account, asset: token, isBuy: o.isBuy, poolId: o.token.poolId ?? "" } });
    }
    const done = await waitFor(row.id);
    if (done.status === "FAILED") return { ok: false as const, error: done.error ?? "failed" };
    const r = done.result as unknown as Record<keyof SwapFill, string>;
    return { ok: true as const, out: fillOut({ hypeGross: BigInt(r.hypeGross), hookFee: BigInt(r.hookFee), tokenAmount: BigInt(r.tokenAmount) }, o.isBuy) };
  }
  payoutTarget(asset: string, to: string, amount: bigint) {
    return asset === HYPE ? { to, value: amount } : { to: asset, data: encodeFunctionData({ abi: erc20Abi, functionName: "transfer", args: [addr(to), amount] }) };
  }

  /**
   * Exactly-once rules:
   *  1. Only one tx is in flight. A row gets one nonce, once, and keeps it forever.
   *  2. The signed tx and its hash are saved BEFORE it is broadcast, so a crash can only re-send the same nonce.
   *  3. A fee bump re-signs the same nonce. If that nonce is used by a tx we did not send, we stop and alert.
   */
  async senderTick(): Promise<boolean> {
    const inflight = await db.outboundTx.findFirst({ where: { status: "SIGNED" } });
    if (inflight) return this.track(inflight);
    const row = await db.outboundTx.findFirst({ where: { status: "QUEUED" }, orderBy: { createdAt: "asc" } });
    if (!row) return false;
    if (await this.ready()) return false;
    const base = { to: addr(row.to), data: row.data as Hex, value: big(row.value) };
    let gas: bigint;
    try {
      gas = await this.client.estimateGas({ account: this.account.address, ...base });
    } catch (e) {
      if (e instanceof BaseError && e.walk((x) => x instanceof InsufficientFundsError)) { await this.warn("Company wallet cannot cover a queued transaction"); return false; }
      if (e instanceof BaseError && e.walk((x) => x instanceof ExecutionRevertedError)) { await atomic((tx) => fail(tx, row, { error: "Would revert on chain" })); return true; }
      throw e; // RPC trouble: stay queued
    }
    gas = (gas * 130n) / 100n;
    const feeCap = (await this.client.getGasPrice()) * 2n;
    // Gas is always paid from platform money, never from user balances.
    if ((await owed(db, A.platform)) < gas * feeCap) { await this.warn("Platform balance is too low to pay gas. Top up the company wallet."); return false; }
    const signed = await atomic(async (tx) => {
      await lock(tx, "sender");
      if (await tx.outboundTx.findFirst({ where: { status: "SIGNED" } })) return null;
      const cur = await tx.outboundTx.findUniqueOrThrow({ where: { id: row.id } });
      if (cur.status !== "QUEUED" || cur.nonce !== null) return null;
      const last = await tx.outboundTx.aggregate({ _max: { nonce: true } });
      const nonce = Math.max(await this.client.getTransactionCount({ address: this.account.address, blockTag: "pending" }), (last._max.nonce ?? -1) + 1);
      const raw = await this.sign(base, nonce, gas, feeCap);
      await tx.outboundTx.update({ where: { id: row.id }, data: { status: "SIGNED", nonce, feeCap: dec(feeCap), hashes: [keccak256(raw)], result: json({ raw, gas }), signedAt: new Date() } });
      return raw;
    });
    if (signed) await this.broadcast(signed);
    return signed !== null;
  }
  private sign = (b: { to: Address; data: Hex; value: bigint }, nonce: number, gas: bigint, feeCap: bigint) =>
    this.account.signTransaction({ ...b, chainId: 99901, type: "eip1559", nonce, gas, maxFeePerGas: feeCap, maxPriorityFeePerGas: 0n });
  private async broadcast(raw: Hex) {
    await this.client.sendRawTransaction({ serializedTransaction: raw }).catch(() => undefined); // "already known" is fine; track() decides
  }
  private lastWarn = 0;
  private async warn(m: string) {
    if (Date.now() - this.lastWarn > 600_000) { this.lastWarn = Date.now(); await alert("critical", m); }
  }
  private async track(row: OutboundTx): Promise<boolean> {
    for (const h of row.hashes) {
      const r = await this.client.getTransactionReceipt({ hash: h as Hex }).catch((e: unknown) => { if (e instanceof BaseError && e.name === "TransactionReceiptNotFoundError") return null; throw e; });
      if (!r) continue;
      if ((await this.client.getBlockNumber()) < r.blockNumber + BigInt(this.env.CONFIRMATIONS)) return false;
      const gas = r.gasUsed * r.effectiveGasPrice;
      if (r.status === "reverted") await atomic((tx) => fail(tx, row, { error: "Reverted on chain", txHash: h, block: r.blockNumber, gas }));
      else await atomic((tx) => finalize(tx, row, { txHash: h, block: r.blockNumber, gas, fill: this.fill(row, r) }));
      return true;
    }
    const age = Date.now() - (row.signedAt?.getTime() ?? 0);
    const saved = row.result as { raw: Hex; gas: string };
    const used = await this.client.getTransactionCount({ address: this.account.address, blockTag: "latest" });
    if (row.nonce !== null && used > row.nonce) { if (age > 60_000) await this.warn(`Nonce ${row.nonce} was used by a transaction Agorand did not send. The sender has stopped. Check the company wallet.`); return false; }
    if (age > 45_000 * row.hashes.length && row.hashes.length < 8 && row.nonce !== null) {
      const feeCap = ((big(row.feeCap) * 125n) / 100n) + 1n;
      const raw = await this.sign({ to: addr(row.to), data: row.data as Hex, value: big(row.value) }, row.nonce, BigInt(saved.gas), feeCap);
      await db.outboundTx.update({ where: { id: row.id }, data: { feeCap: dec(feeCap), hashes: { push: keccak256(raw) }, result: json({ raw, gas: saved.gas }) } });
      await this.broadcast(raw);
    } else await this.broadcast(saved.raw);
    return false;
  }
  private fill(row: OutboundTx, r: TransactionReceipt): SwapFill | undefined {
    const m = metaOf(row);
    if (m.kind !== "SWAP") return undefined;
    const l = parseEventLogs({ abi: hookAbi, eventName: "AgorandSwap", logs: r.logs }).find((x) => isAddressEqual(x.address, this.hook) && x.args.poolId === m.poolId);
    return l && { hypeGross: l.args.hypeGross, hookFee: l.args.hookFee, tokenAmount: l.args.tokenAmount };
  }
  async setReference(items: { token: Token; tick: number }[]) {
    if (!this.env.ORACLE_ENABLED || !items.length) return;
    if (await db.outboundTx.findFirst({ where: { key: { startsWith: "ref:" }, status: { in: ["QUEUED", "SIGNED"] } } })) return;
    await enqueue(db, { key: `ref:${Date.now()}`, to: this.hook, data: encodeFunctionData({ abi: hookAbi, functionName: "setReference", args: [items.map((i) => i.token.poolId as Hex), items.map((i) => i.tick)] }), meta: { kind: "PLAIN" } });
  }
  async deposit(address: string, txHash: string) {
    const hash = txHash as Hex;
    const [tx, r] = await Promise.all([this.client.getTransaction({ hash }), this.client.getTransactionReceipt({ hash })]).catch(() => { throw new UserError("Transaction not found yet. Try again in a few seconds.", 425); });
    if (r.status !== "success") throw new UserError("That transaction failed on chain");
    if (tx.from.toLowerCase() !== address) throw new UserError("That deposit came from a different wallet");
    if (tx.to?.toLowerCase() !== this.env.COMPANY_WALLET_ADDRESS || tx.value === 0n) throw new UserError("That transaction did not send HYPE to the Agorand wallet");
    // The indexer cursor is behind head by CONFIRMATIONS, so waiting for it covers both finality and reconciliation order.
    const cursor = await this.reconBlock();
    if (cursor === null || cursor < r.blockNumber) throw new UserError("Waiting for confirmations", 425);
    return { amount: tx.value, block: r.blockNumber };
  }
}
