import { HYPE, INDEX_SHARE } from "@agorand/shared";
import { dec, lock, type Tx, UserError, big, db } from "./db";

/**
 * Double-entry ledger. Positive = assets up, negative = liabilities/equity up. Each tx sums to zero per asset.
 * `asset:wallet` mirrors the company wallet on chain. Everything else explains who that money belongs to.
 */
export const A = {
  wallet: "asset:wallet",
  balance: (a: string) => `user:${a}:balance`,
  cashback: (a: string) => `user:${a}:cashback`,
  stream: (a: string) => `user:${a}:stream`,
  shares: (a: string) => `user:${a}:shares`,
  sharesSupply: "index:shares",
  sharesLocked: (op: string) => `index:locked:${op}`,
  index: "index:fund",
  indexPending: "index:pending",
  private: (tokenId: string) => `private:${tokenId}`,
  bid: (listing: string) => `bid:${listing}`,
  payouts: "payouts:pending",
  platform: "platform",
  suspense: "suspense",
} as const;
export interface Entry { account: string; asset?: string; amount: bigint }

/** Returns false if this key was already posted. Must run inside a DB transaction. */
export async function post(tx: Tx, o: { key: string; kind: string; ref?: string; block?: bigint | null; entries: Entry[] }): Promise<boolean> {
  const sums = new Map<string, bigint>();
  const entries = o.entries.filter((e) => e.amount !== 0n);
  for (const e of entries) sums.set(e.asset ?? HYPE, (sums.get(e.asset ?? HYPE) ?? 0n) + e.amount);
  for (const [asset, s] of sums) if (s !== 0n) throw new Error(`unbalanced ${asset} in ${o.key}: ${s}`);
  const made = await tx.ledgerTx.createMany({ data: [{ key: o.key, kind: o.kind, ref: o.ref, blockNumber: o.block ?? null }], skipDuplicates: true });
  if (made.count === 0) return false;
  const t = await tx.ledgerTx.findUniqueOrThrow({ where: { key: o.key } });
  await tx.ledgerEntry.createMany({ data: entries.map((e) => ({ txId: t.id, account: e.account, asset: e.asset ?? HYPE, amount: dec(e.amount) })) });
  return true;
}
/** Amount owed on a liability account (or held, when negated for asset:wallet). */
export async function owed(tx: Tx, account: string, asset: string = HYPE): Promise<bigint> {
  const r = await tx.ledgerEntry.aggregate({ _sum: { amount: true }, where: { account, asset } });
  return -big(r._sum.amount);
}
export const held = async (tx: Tx, asset: string = HYPE) => -(await owed(tx, A.wallet, asset));
export const move = (from: string, to: string, amount: bigint, asset: string = HYPE): Entry[] => [{ account: from, asset, amount }, { account: to, asset, amount: -amount }];

/** Lock, check, then move. A replayed key is a no-op and returns false. */
export async function spend(tx: Tx, o: { key: string; kind: string; ref?: string; from: string; to: string; amount: bigint; asset?: string }): Promise<boolean> {
  await lock(tx, o.from);
  if (await tx.ledgerTx.findUnique({ where: { key: o.key } })) return false;
  const have = await owed(tx, o.from, o.asset);
  if (have < o.amount) throw new UserError("Not enough Agorand balance", 402);
  return post(tx, { key: o.key, kind: o.kind, ref: o.ref, entries: move(o.from, o.to, o.amount, o.asset) });
}
/** Queue a payout: reserves the money in the ledger in the same DB transaction, so it can never be paid twice. */
export async function queuePayout(tx: Tx, o: { key: string; address: string; to?: string; asset?: string; amount: bigint; kind: string; from: string }) {
  const old = await tx.payout.findUnique({ where: { key: o.key } });
  if (old) return old;
  if (!(await spend(tx, { key: `payout:${o.key}`, kind: "payout_queued", from: o.from, to: A.payouts, amount: o.amount, asset: o.asset }))) throw new UserError("Already processed", 409);
  return tx.payout.create({ data: { key: o.key, address: o.address, to: o.to ?? o.address, asset: o.asset ?? HYPE, amount: dec(o.amount), kind: o.kind, source: o.from } });
}
export const sharesOf = (a: string) => owed(db, A.shares(a), INDEX_SHARE);
export const totalShares = async (tx: Tx) => -(await owed(tx, A.sharesSupply, INDEX_SHARE));
