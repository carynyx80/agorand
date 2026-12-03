import { type Curve, erc20Abi, factoryAbi, hookAbi, sqrtToPrice } from "@agorand/shared";
import { type Address, type Hex, parseAbiItem, parseEventLogs } from "viem";
import { atomic, big, db, dec, json } from "./db";
import type { Env } from "./env";
import { ingestLaunch, ingestSwap, ingestTransfer } from "./ingest";
import type { LiveChain } from "./live";
import { A, owed, post } from "./ledger";
import { alert, saveSettings, settings } from "./settings";

const SPAN = 2000n;
export const indexerState = { head: 0n, block: 0n, at: 0, error: null as string | null };

/** Reads only blocks that are CONFIRMATIONS deep, saves a cursor with its hash, and rolls back if that hash changes. */
export async function indexOnce(env: Env, chain: LiveChain): Promise<boolean> {
  const c = chain.client;
  indexerState.head = await c.getBlockNumber();
  const safe = indexerState.head - BigInt(env.CONFIRMATIONS);
  const saved = (await db.setting.findUnique({ where: { key: "cursor" } }))?.value as { block: string; hash: string } | undefined;
  if (!saved) {
    const start = (env.START_BLOCK ?? safe) - 1n;
    const b = await c.getBlock({ blockNumber: start });
    const opening = await c.getBalance({ address: env.COMPANY_WALLET_ADDRESS, blockNumber: start });
    await atomic(async (tx) => {
      await post(tx, { key: "opening", kind: "opening", block: start, entries: [{ account: A.wallet, amount: opening }, { account: A.platform, amount: -opening }] });
      await setCursor(tx, start, b.hash);
    });
    return true;
  }
  const cur = BigInt(saved.block);
  indexerState.block = cur;
  indexerState.at = Date.now();
  if ((await c.getBlock({ blockNumber: cur })).hash !== saved.hash) { await rollback(chain, cur); return true; }
  if (cur >= safe) return false;
  const from = cur + 1n;
  const to = from + SPAN - 1n < safe ? from + SPAN - 1n : safe;
  const factory = env.FACTORY_ADDRESS as Address;
  const hook = env.HOOK_ADDRESS as Address;
  const [end, launches, hookLogs] = await Promise.all([c.getBlock({ blockNumber: to }), c.getLogs({ address: factory, fromBlock: from, toBlock: to }), c.getLogs({ address: hook, fromBlock: from, toBlock: to })]);
  for (const l of parseEventLogs({ abi: factoryAbi, eventName: "Launched", logs: launches })) {
    const a = l.args;
    const [b, name, symbol, curve] = await Promise.all([
      c.getBlock({ blockNumber: l.blockNumber }),
      c.readContract({ address: a.token, abi: [parseAbiItem("function name() view returns (string)")], functionName: "name" }),
      c.readContract({ address: a.token, abi: [parseAbiItem("function symbol() view returns (string)")], functionName: "symbol" }),
      c.readContract({ address: hook, abi: hookAbi, functionName: "curveOf", args: [a.poolId] }),
    ]);
    await ingestLaunch({ launchKey: a.launchId, address: a.token.toLowerCase(), creator: a.creator.toLowerCase(), poolId: a.poolId, positionId: a.positionId.toString(), hypeLiquidity: a.hypeLiquidity, launchFee: a.launchFee, openAt: Number(a.openAt), ts: Number(b.timestamp), txHash: l.transactionHash, blockNumber: l.blockNumber, curve: { ...curve, steps: [...curve.steps] } as Curve, name, symbol });
  }
  const tokens = await db.token.findMany({ where: { status: "LIVE" }, select: { id: true, address: true, poolId: true } });
  for (let i = 0; i < tokens.length; i += 200) {
    const part = tokens.slice(i, i + 200);
    const logs = parseEventLogs({ abi: erc20Abi, eventName: "Transfer", logs: await c.getLogs({ address: part.map((t) => t.address as Address), event: parseAbiItem("event Transfer(address indexed from, address indexed to, uint256 value)"), fromBlock: from, toBlock: to }) });
    for (const l of logs) {
      const t = part.find((x) => x.address === l.address.toLowerCase());
      if (t) await ingestTransfer(t.id, { from: l.args.from.toLowerCase(), to: l.args.to.toLowerCase(), amount: l.args.value, txHash: l.transactionHash, logIndex: l.logIndex, blockNumber: l.blockNumber, blockHash: l.blockHash });
    }
  }
  for (const l of parseEventLogs({ abi: hookAbi, logs: hookLogs })) {
    const t = "poolId" in l.args ? tokens.find((x) => x.poolId === (l.args as { poolId: Hex }).poolId) : undefined;
    if (!t) continue;
    const b = await c.getBlock({ blockNumber: l.blockNumber });
    if (l.eventName === "ReferenceSet") await db.token.update({ where: { id: t.id }, data: { refTick: l.args.refTick, refAt: Number(b.timestamp) } });
    if (l.eventName === "AgorandSwap") {
      const a = l.args;
      await ingestSwap(t.id, { txHash: l.transactionHash, logIndex: l.logIndex, blockNumber: l.blockNumber, blockHash: l.blockHash, ts: Number(b.timestamp), trader: a.trader.toLowerCase(), isBuy: a.isBuy, hypeGross: a.hypeGross, tokenAmount: a.tokenAmount, hookFee: a.hookFee, sniperTax: a.sniperTax, hookFeePips: a.hookFeePips, lpFeePips: a.lpFeePips, priceHype: sqrtToPrice(a.sqrtPriceX96), tick: a.tick }, env.COMPANY_WALLET_ADDRESS, (x) => chain.agorandBalance(x));
    }
  }
  await atomic((tx) => setCursor(tx, to, end.hash));
  indexerState.block = to;
  return to < safe;
}
type T = Parameters<Parameters<typeof atomic>[0]>[0];
async function setCursor(tx: T, block: bigint, hash: string) {
  const value = json({ block: block.toString(), hash });
  await tx.setting.upsert({ where: { key: "cursor" }, create: { key: "cursor", value }, update: { value } });
  await tx.checkpoint.upsert({ where: { block }, create: { block, hash }, update: { hash } });
  await tx.checkpoint.deleteMany({ where: { block: { lt: block - 500_000n } } });
}
async function rollback(chain: LiveChain, at: bigint) {
  const points = await db.checkpoint.findMany({ where: { block: { lt: at } }, orderBy: { block: "desc" }, take: 200 });
  for (const p of points) {
    if ((await chain.client.getBlock({ blockNumber: p.block })).hash !== p.hash) continue;
    await orphanAfter(p.block);
    await atomic(async (tx) => { await tx.checkpoint.deleteMany({ where: { block: { gt: p.block } } }); await setCursor(tx, p.block, p.hash); });
    const s = await settings();
    await saveSettings({ ...s, pause: { ...s.pause, payouts: true, index: true, private: true } });
    await alert("critical", `Reorg below ${at}: rolled back to ${p.block}. Payouts, index and private window are paused. Check reconciliation, then resume.`);
    return;
  }
  throw new Error("reorg deeper than all checkpoints");
}
/** Reverses the ledger effect of swaps above `block` with new entries. Nothing is deleted. */
export async function orphanAfter(block: bigint) {
  const bad = await db.swap.findMany({ where: { blockNumber: { gt: block }, orphaned: false } });
  for (const s of bad) {
    await atomic(async (tx) => {
      const key = `swap:${s.txHash}:${s.logIndex}:${s.blockHash}`;
      const orig = await tx.ledgerTx.findUnique({ where: { key }, include: { entries: true } });
      if (orig) await post(tx, { key: `reverse:${key}`, kind: "reorg_reversal", ref: orig.id, block: orig.blockNumber, entries: orig.entries.map((e) => ({ account: e.account, asset: e.asset, amount: -big(e.amount) })) });
      await tx.swap.update({ where: { id: s.id }, data: { orphaned: true } });
      const sign = s.isBuy ? 1n : -1n;
      const dh = s.isBuy ? big(s.hypeGross) - big(s.hookFee) : big(s.hypeGross);
      await tx.token.update({ where: { id: s.tokenId }, data: { reserveHype: { decrement: dec(sign * dh) }, reserveToken: { increment: dec(sign * big(s.tokenAmount)) } } });
    });
  }
  await db.transfer.updateMany({ where: { blockNumber: { gt: block }, orphaned: false }, data: { orphaned: true } });
  return bad.length;
}
export const platformBalance = () => owed(db, A.platform);
