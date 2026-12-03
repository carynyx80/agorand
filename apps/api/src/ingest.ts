import { type Curve, decayedVol, priceOf, splitFee, SUPPLY, type TokenDto, type TradeDto, cashbackTier } from "@agorand/shared";
import type { Swap, Token } from "@prisma/client";
import { atomic, big, db, dec, lock, type Tx } from "./db";
import { A, move, owed, post } from "./ledger";
import { settings } from "./settings";
import { publish } from "./bus";

export interface SwapEvent {
  txHash: string; logIndex: number; blockNumber: bigint; blockHash: string; ts: number; trader: string; isBuy: boolean;
  hypeGross: bigint; tokenAmount: bigint; hookFee: bigint; sniperTax: bigint; hookFeePips: number; lpFeePips: number; priceHype: number; tick: number;
  reserves?: { hype: bigint; token: bigint };
}
/** Who owns the creator share of a fee earned at `ts`. */
export async function streamOwner(tx: Tx, t: Pick<Token, "id" | "creator">, ts: Date): Promise<string> {
  const l = await tx.streamListing.findFirst({ where: { tokenId: t.id, status: "SOLD", rightStart: { lte: ts }, rightEnd: { gt: ts } } });
  return l?.buyer ?? t.creator;
}
/** Single entry point for swaps in both modes. Safe to call twice for the same log. */
export async function ingestSwap(tokenId: string, e: SwapEvent, company: string, agorandBalance: (a: string) => Promise<bigint>, extra?: (tx: Tx) => Promise<void>): Promise<boolean> {
  const s = await settings();
  const tier = e.trader === company ? 0 : cashbackTier(await agorandBalance(e.trader)).shareBps;
  const row = await atomic(async (tx) => {
    await lock(tx, `token:${tokenId}`);
    const made = await tx.swap.createMany({ data: [{ tokenId, txHash: e.txHash, logIndex: e.logIndex, blockNumber: e.blockNumber, blockHash: e.blockHash, ts: new Date(e.ts * 1000), trader: e.trader, isBuy: e.isBuy, hypeGross: dec(e.hypeGross), tokenAmount: dec(e.tokenAmount), hookFee: dec(e.hookFee), sniperTax: dec(e.sniperTax), hookFeePips: e.hookFeePips, lpFeePips: e.lpFeePips, priceHype: e.priceHype, tick: e.tick }], skipDuplicates: true });
    if (!made.count) return null;
    if (extra) await extra(tx);
    const t = await tx.token.findUniqueOrThrow({ where: { id: tokenId } });
    const split = splitFee(e.hookFee, s.creatorBps, s.cashbackBps, tier);
    const owner = await streamOwner(tx, t, new Date(e.ts * 1000));
    await post(tx, { key: `swap:${e.txHash}:${e.logIndex}:${e.blockHash}`, kind: "swap_fee", ref: tokenId, block: e.blockNumber, entries: [
      { account: A.wallet, amount: e.hookFee }, { account: A.stream(owner), amount: -split.creator }, { account: A.cashback(e.trader), amount: -split.cashback }, { account: A.platform, amount: -split.platform },
    ] });
    const c = t.curve as unknown as Curve;
    const x = e.reserves?.hype ?? big(t.reserveHype) + (e.isBuy ? e.hypeGross - e.hookFee : -e.hypeGross);
    const y = e.reserves?.token ?? big(t.reserveToken) + (e.isBuy ? -e.tokenAmount : e.tokenAmount);
    await tx.token.update({ where: { id: tokenId }, data: {
      reserveHype: dec(x), reserveToken: dec(y), priceHype: e.priceHype, tick: e.tick,
      volAcc: decayedVol(c, t, e.ts) + (t.tick === 0 ? 0 : Math.abs(e.tick - t.tick)), volAt: e.ts,
    } });
    return { swap: await tx.swap.findUniqueOrThrow({ where: { txHash_logIndex_blockHash: { txHash: e.txHash, logIndex: e.logIndex, blockHash: e.blockHash } } }), t };
  });
  if (!row) return false;
  publish({ type: "swap", token: row.t.address ?? "", trade: tradeDto(row.swap, row.t) });
  return true;
}
export const tradeDto = (s: Swap, t?: Pick<Token, "symbol" | "address">): TradeDto => ({ id: s.id, ts: s.ts.getTime(), trader: s.trader, isBuy: s.isBuy, hypeWei: s.hypeGross.toFixed(0), tokenWei: s.tokenAmount.toFixed(0), feePips: s.hookFeePips + s.lpFeePips, sniperTaxWei: s.sniperTax.toFixed(0), priceHype: s.priceHype, txHash: s.txHash, ...(t ? { symbol: t.symbol, token: t.address ?? "" } : {}) });

export interface LaunchEvent { launchKey: string; address: string; creator: string; poolId: string; positionId: string; hypeLiquidity: bigint; launchFee: bigint; openAt: number; ts: number; txHash: string; blockNumber: bigint; curve: Curve; name: string; symbol: string }
export async function ingestLaunch(e: LaunchEvent): Promise<Token> {
  const t = await atomic(async (tx) => {
    await lock(tx, `launch:${e.launchKey}`);
    const draft = await tx.token.findUnique({ where: { launchKey: e.launchKey } });
    const mine = draft && draft.creator === e.creator && draft.name === e.name && draft.symbol === e.symbol;
    if (mine && draft.status === "LIVE") return draft;
    const known = await tx.token.findUnique({ where: { address: e.address } });
    if (known) return known;
    const price = priceOf(e.hypeLiquidity, SUPPLY);
    const live = { address: e.address, status: "LIVE", error: null, poolId: e.poolId, positionId: e.positionId, txHash: e.txHash, blockNumber: e.blockNumber, launchedAt: new Date(e.ts * 1000), openAt: new Date(e.openAt * 1000), curve: JSON.parse(JSON.stringify(e.curve)) as object, hypeLiquidity: dec(e.hypeLiquidity), launchFee: dec(e.launchFee), reserveHype: dec(e.hypeLiquidity), reserveToken: dec(SUPPLY), priceHype: price, tick: Math.floor(Math.log(1 / price) / Math.log(1.0001)), volAt: e.ts };
    // A launch sent straight to the contract, without our form, still shows up, using on-chain data only.
    const token = mine
      ? await tx.token.update({ where: { id: draft.id }, data: live })
      : await tx.token.create({ data: { ...live, launchKey: draft ? `${e.launchKey}:${e.address}` : e.launchKey, creator: e.creator, name: e.name.slice(0, 64), symbol: e.symbol.slice(0, 16), flagged: true } });
    await post(tx, { key: `launch:${e.txHash}:${e.address}`, kind: "launch_fee", ref: token.id, block: e.blockNumber, entries: move(A.wallet, A.platform, e.launchFee) });
    if (e.openAt > e.ts) {
      const closes = e.openAt - Math.min(60, Math.floor((e.openAt - e.ts) / 3)); // leaves time to execute before the public open
      await tx.privateRound.create({ data: { tokenId: token.id, closesAt: new Date(closes * 1000) } });
    }
    if (mine && token.streamDays && token.streamPrice) await tx.streamListing.create({ data: { key: `launch:${token.id}`, tokenId: token.id, seller: token.creator, kind: "FIXED", days: token.streamDays, price: token.streamPrice } });
    return token;
  });
  publish({ type: "launch", token: (await tokenDtos([t]))[0] as TokenDto });
  return t;
}
export async function ingestTransfer(tokenId: string, e: { from: string; to: string; amount: bigint; txHash: string; logIndex: number; blockNumber: bigint; blockHash: string }) {
  await db.transfer.createMany({ data: [{ ...e, tokenId, amount: dec(e.amount) }], skipDuplicates: true });
}
export interface HolderRow { tokenId: string; address: string; amount: string }
export const holderRows = (ids: string[]) => db.$queryRaw<HolderRow[]>`
  SELECT "tokenId", address, SUM(d)::text AS amount FROM (
    SELECT "tokenId", "to" AS address, amount AS d FROM "Transfer" WHERE "tokenId" = ANY(${ids}) AND NOT orphaned
    UNION ALL SELECT "tokenId", "from", -amount FROM "Transfer" WHERE "tokenId" = ANY(${ids}) AND NOT orphaned) t
  WHERE address NOT IN ('0x0000000000000000000000000000000000000000', '0x000000000000000000000000000000000000dead')
  GROUP BY 1, 2 HAVING SUM(d) > 0 ORDER BY SUM(d) DESC`;
export const poolAddresses = new Set<string>();

export async function tokenDtos(tokens: Token[]): Promise<TokenDto[]> {
  const ids = tokens.map((t) => t.id);
  if (!ids.length) return [];
  const day = new Date(Date.now() - 86_400_000);
  const [agg, tax, holders, before] = await Promise.all([
    db.swap.groupBy({ by: ["tokenId"], where: { tokenId: { in: ids }, ts: { gte: day }, orphaned: false }, _sum: { hypeGross: true }, _count: true }),
    db.$queryRaw<{ tokenId: string; tax: string; sniped: string; vol: string }[]>`SELECT "tokenId", SUM("sniperTax")::text AS tax, COALESCE(SUM("hypeGross") FILTER (WHERE "sniperTax" > 0 AND "isBuy"), 0)::text AS sniped, COALESCE(SUM("hypeGross") FILTER (WHERE "isBuy"), 0)::text AS vol FROM "Swap" WHERE "tokenId" = ANY(${ids}) AND NOT orphaned GROUP BY 1`,
    holderRows(ids),
    db.$queryRaw<{ tokenId: string; p: number }[]>`SELECT DISTINCT ON ("tokenId") "tokenId", "priceHype" AS p FROM "Swap" WHERE "tokenId" = ANY(${ids}) AND ts < ${day} AND NOT orphaned ORDER BY "tokenId", ts DESC`,
  ]);
  return tokens.map((t) => {
    const a = agg.find((r) => r.tokenId === t.id);
    const x = tax.find((r) => r.tokenId === t.id);
    const start = before.find((r) => r.tokenId === t.id)?.p ?? Number(t.hypeLiquidity) / Number(SUPPLY);
    return {
      id: t.id, address: t.address ?? "", name: t.name, symbol: t.symbol, description: t.description, imageUrl: t.imageUrl, x: t.x, telegram: t.telegram, website: t.website, creator: t.creator,
      launchedAt: t.launchedAt?.getTime() ?? 0, openAt: t.openAt?.getTime() ?? 0, priceHype: t.priceHype, mcapHype: t.priceHype * 1e9, liquidityHype: Number(t.reserveHype) / 1e18,
      volume24h: Number(a?._sum.hypeGross ?? 0) / 1e18, trades24h: a?._count ?? 0, change24h: start > 0 ? (t.priceHype / start - 1) * 100 : null,
      holders: holders.filter((h) => h.tokenId === t.id && !poolAddresses.has(h.address)).length, sniperTaxWei: x?.tax ?? "0", sniperShare: x && Number(x.vol) > 0 ? Number(x.sniped) / Number(x.vol) : 0,
      flagged: t.flagged, privateMinutes: t.privateMinutes, txHash: t.txHash, positionId: t.positionId, poolId: t.poolId,
    };
  });
}
export const liabilityOf = (account: string, asset?: string) => owed(db, account, asset);
