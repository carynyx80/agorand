import type { StreamDto } from "@agorand/shared";
import type { Prisma } from "@prisma/client";
import { atomic, big, db, dec, lock, type Tx, UserError } from "./db";
import { A, move, owed, post, queuePayout, spend } from "./ledger";
import { publish } from "./bus";
import { parseEther } from "viem";

const DAY = 86_400_000;
async function assertFree(tx: Tx, tokenId: string) {
  if (await tx.streamListing.findFirst({ where: { tokenId, OR: [{ status: "OPEN" }, { status: "SOLD", rightEnd: { gt: new Date() } }] } })) throw new UserError("This fee stream is already listed or sold for the current period", 409);
}
export async function listStream(address: string, o: { key: string; token: string; days: number; kind: string; price: bigint; auctionHours: number }) {
  return atomic(async (tx) => {
    const key = `${address}:${o.key}`;
    const old = await tx.streamListing.findUnique({ where: { key } });
    if (old) return old;
    const t = await tx.token.findUnique({ where: { address: o.token } });
    if (!t || t.status !== "LIVE") throw new UserError("Token not found", 404);
    if (t.creator !== address) throw new UserError("Only the creator can sell this fee stream", 403);
    await lock(tx, `stream:${t.id}`);
    await assertFree(tx, t.id);
    return tx.streamListing.create({ data: { key, tokenId: t.id, seller: address, kind: o.kind, days: o.days, price: dec(o.price), endsAt: o.kind === "AUCTION" ? new Date(Date.now() + o.auctionHours * 3_600_000) : null } });
  });
}
// Block timestamps are whole seconds, so the right starts on a whole second too.
const sell = (tx: Tx, id: string, buyer: string, days: number) => { const start = new Date(Math.floor(Date.now() / 1000) * 1000); return tx.streamListing.update({ where: { id }, data: { status: "SOLD", buyer, rightStart: start, rightEnd: new Date(start.getTime() + days * DAY) } }); };

export async function buyStream(address: string, id: string, key: string) {
  const r = await atomic(async (tx) => {
    await lock(tx, `listing:${id}`);
    const l = await tx.streamListing.findUnique({ where: { id } });
    if (!l) throw new UserError("Listing not found", 404);
    if (l.status === "SOLD" && l.buyer === address) return l;
    if (l.status !== "OPEN" || l.kind !== "FIXED") throw new UserError("This stream is no longer for sale", 409);
    if (l.seller === address) throw new UserError("You already own this stream");
    if (!(await spend(tx, { key: `stream:${id}:${address}:${key}`, kind: "stream_sale", ref: id, from: A.balance(address), to: A.stream(l.seller), amount: big(l.price) }))) throw new UserError("Already processed", 409);
    return sell(tx, id, address, l.days);
  });
  publish({ type: "update", topic: "streams" });
  return r;
}
export async function bidStream(address: string, id: string, key: string, amount: bigint) {
  await atomic(async (tx) => {
    await lock(tx, `listing:${id}`);
    const l = await tx.streamListing.findUnique({ where: { id } });
    const k = `bid:${id}:${address}:${key}`;
    if (await tx.ledgerTx.findUnique({ where: { key: k } })) return;
    if (!l || l.kind !== "AUCTION" || l.status !== "OPEN" || !l.endsAt || l.endsAt < new Date()) throw new UserError("This auction has ended", 409);
    if (l.seller === address) throw new UserError("You cannot bid on your own stream");
    const min = l.highBid ? (big(l.highBid) * 105n) / 100n : big(l.price);
    if (amount < min) throw new UserError(`Minimum bid is ${Number(min) / 1e18} HYPE`);
    if (l.highBid && l.highBidder) await post(tx, { key: `outbid:${k}`, kind: "outbid_refund", ref: id, entries: move(A.bid(id), A.balance(l.highBidder), big(l.highBid)) });
    await spend(tx, { key: k, kind: "stream_bid", ref: id, from: A.balance(address), to: A.bid(id), amount });
    const soon = l.endsAt.getTime() - Date.now() < 300_000; // anti-snipe: late bids extend the auction
    await tx.streamListing.update({ where: { id }, data: { highBid: dec(amount), highBidder: address, bids: { increment: 1 }, ...(soon ? { endsAt: new Date(Date.now() + 300_000) } : {}) } });
  });
  publish({ type: "update", topic: "streams" });
}
export async function cancelStream(address: string, id: string) {
  await atomic(async (tx) => {
    await lock(tx, `listing:${id}`);
    const l = await tx.streamListing.findUnique({ where: { id } });
    if (!l || l.seller !== address) throw new UserError("Listing not found", 404);
    if (l.status !== "OPEN" || l.highBid) throw new UserError("This listing can no longer be cancelled", 409);
    await tx.streamListing.update({ where: { id }, data: { status: "CANCELLED" } });
  });
}
export async function settleAuctions() {
  for (const { id } of await db.streamListing.findMany({ where: { status: "OPEN", kind: "AUCTION", endsAt: { lte: new Date() } }, select: { id: true } })) {
    await atomic(async (tx) => {
      await lock(tx, `listing:${id}`);
      const l = await tx.streamListing.findUniqueOrThrow({ where: { id } });
      if (l.status !== "OPEN" || !l.endsAt || l.endsAt > new Date()) return;
      if (!l.highBid || !l.highBidder) { await tx.streamListing.update({ where: { id }, data: { status: "EXPIRED" } }); return; }
      await post(tx, { key: `auction:${id}`, kind: "stream_sale", ref: id, entries: move(A.bid(id), A.stream(l.seller), big(l.highBid)) });
      await tx.streamListing.update({ where: { id }, data: { price: l.highBid } });
      await sell(tx, id, l.highBidder, l.days);
    });
    publish({ type: "update", topic: "streams" });
  }
}
export const MIN_STREAM_PAYOUT = parseEther("0.01");
/** Hourly: everything on a stream account above the minimum becomes one payout. The hour is the idempotency key. */
export async function payStreams(hour = Math.floor(Date.now() / 3_600_000)) {
  const rows = await db.$queryRaw<{ account: string }[]>`SELECT account FROM "LedgerEntry" WHERE account LIKE 'user:%:stream' AND asset = 'HYPE' GROUP BY 1 HAVING -SUM(amount) >= ${MIN_STREAM_PAYOUT.toString()}::numeric`;
  let n = 0;
  for (const { account } of rows) {
    const address = account.split(":")[1] ?? "";
    await atomic(async (tx) => {
      await lock(tx, account);
      const key = `stream:${address}:${hour}`;
      if (await tx.payout.findUnique({ where: { key } })) return;
      const amount = await owed(tx, account);
      if (amount < MIN_STREAM_PAYOUT) return;
      await queuePayout(tx, { key, address, amount, kind: "stream", from: account });
      n++;
    });
  }
  return n;
}
export async function streamDtos(where: Prisma.StreamListingWhereInput): Promise<StreamDto[]> {
  const rows = await db.streamListing.findMany({ where, include: { token: true }, orderBy: { createdAt: "desc" }, take: 200 });
  const ids = [...new Set(rows.map((r) => r.tokenId))];
  const week = new Date(Date.now() - 7 * DAY);
  const { creatorBps } = await (await import("./settings")).settings();
  const fees = await db.swap.groupBy({ by: ["tokenId"], where: { tokenId: { in: ids }, ts: { gte: week }, orphaned: false }, _sum: { hookFee: true } });
  return Promise.all(rows.map(async (l) => {
    const f7 = (big(fees.find((f) => f.tokenId === l.tokenId)?._sum.hookFee) * BigInt(creatorBps)) / 10_000n;
    const age = Math.min(7, (Date.now() - (l.token.launchedAt?.getTime() ?? Date.now())) / DAY);
    const price = big(l.highBid ?? l.price);
    // Estimates need at least a day of real history. Otherwise the UI says so.
    const est = age >= 1 ? BigInt(Math.round((Number(f7) / age) * l.days)) : null;
    const earned = l.rightStart && l.rightEnd ? (big((await db.swap.aggregate({ _sum: { hookFee: true }, where: { tokenId: l.tokenId, orphaned: false, ts: { gte: l.rightStart, lt: l.rightEnd } } }))._sum.hookFee) * BigInt(creatorBps)) / 10_000n : 0n;
    return { id: l.id, token: l.token.address ?? "", symbol: l.token.symbol, imageUrl: l.token.imageUrl, seller: l.seller, kind: l.kind as "FIXED" | "AUCTION", days: l.days, priceWei: l.price.toFixed(0), status: l.status as StreamDto["status"], highBidWei: l.highBid?.toFixed(0) ?? null, highBidder: l.highBidder, auctionEndsAt: l.endsAt?.getTime() ?? null, rightStart: l.rightStart?.getTime() ?? null, rightEnd: l.rightEnd?.getTime() ?? null, owner: l.buyer, fees7dWei: f7.toString(), estPeriodWei: est?.toString() ?? null, estYieldPct: est !== null && price > 0n ? (Number(est) / Number(price) - 1) * 100 : null, historyDays: age, earnedWei: earned.toString() };
  }));
}
