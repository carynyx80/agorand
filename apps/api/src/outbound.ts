import { HYPE } from "@agorand/shared";
import type { OutboundTx } from "@prisma/client";
import { big, dec, json, type Tx, db } from "./db";
import { A, type Entry, post } from "./ledger";
import { publish } from "./bus";

export type Meta = { kind: "PAYOUT"; payoutId: string } | { kind: "SWAP"; account: string; asset: string; isBuy: boolean; poolId: string } | { kind: "PLAIN" };
export interface SwapFill { hypeGross: bigint; hookFee: bigint; tokenAmount: bigint }
export const metaOf = (r: OutboundTx) => r.meta as unknown as Meta;
export const fillOut = (f: SwapFill, isBuy: boolean) => (isBuy ? f.tokenAmount : f.hypeGross - f.hookFee);

export async function enqueue(tx: Tx, o: { key: string; to: string; data?: string; value?: bigint; meta: Meta }): Promise<OutboundTx> {
  await tx.outboundTx.createMany({ data: [{ key: o.key, kind: o.meta.kind, to: o.to, data: o.data ?? "0x", value: dec(o.value ?? 0n), meta: json(o.meta), hashes: [] }], skipDuplicates: true });
  return tx.outboundTx.findUniqueOrThrow({ where: { key: o.key } });
}
/** Final success. Ledger entries and the status change commit together, guarded by the row's previous status. */
export async function finalize(tx: Tx, row: OutboundTx, o: { txHash: string; block: bigint | null; gas: bigint; fill?: SwapFill }) {
  const hit = await tx.outboundTx.updateMany({ where: { id: row.id, status: { in: ["QUEUED", "SIGNED"] } }, data: { status: "CONFIRMED", txHash: o.txHash, blockNumber: o.block, result: o.fill ? json(o.fill) : undefined } });
  if (!hit.count) return;
  const entries: Entry[] = [{ account: A.wallet, amount: -o.gas }, { account: A.platform, amount: o.gas }];
  const m = metaOf(row);
  if (m.kind === "PAYOUT") {
    const p = await tx.payout.findUniqueOrThrow({ where: { id: m.payoutId } });
    entries.push({ account: A.payouts, asset: p.asset, amount: big(p.amount) }, { account: A.wallet, asset: p.asset, amount: -big(p.amount) });
    await tx.payout.update({ where: { id: p.id }, data: { status: "CONFIRMED", txHash: o.txHash } });
  }
  if (m.kind === "SWAP") {
    if (!o.fill) throw new Error(`swap ${row.id} confirmed without a swap event`);
    const hype = m.isBuy ? -o.fill.hypeGross : fillOut(o.fill, false);
    const tok = m.isBuy ? o.fill.tokenAmount : -o.fill.tokenAmount;
    entries.push({ account: A.wallet, asset: HYPE, amount: hype }, { account: m.account, asset: HYPE, amount: -hype }, { account: A.wallet, asset: m.asset, amount: tok }, { account: m.account, asset: m.asset, amount: -tok });
  }
  await post(tx, { key: `out:${row.id}`, kind: `out_${m.kind.toLowerCase()}`, ref: row.id, block: o.block, entries });
  publish({ type: "update", topic: "payouts" });
}
/** Final failure: nothing left the wallet except gas. Reserved payout money goes back to where it came from. */
export async function fail(tx: Tx, row: OutboundTx, o: { error: string; txHash?: string; block?: bigint; gas?: bigint }) {
  const hit = await tx.outboundTx.updateMany({ where: { id: row.id, status: { in: ["QUEUED", "SIGNED"] } }, data: { status: "FAILED", error: o.error.slice(0, 300), txHash: o.txHash, blockNumber: o.block } });
  if (!hit.count) return;
  const gas = o.gas ?? 0n;
  const entries: Entry[] = [{ account: A.wallet, amount: -gas }, { account: A.platform, amount: gas }];
  const m = metaOf(row);
  if (m.kind === "PAYOUT") {
    const p = await tx.payout.findUniqueOrThrow({ where: { id: m.payoutId } });
    entries.push({ account: A.payouts, asset: p.asset, amount: big(p.amount) }, { account: p.source, asset: p.asset, amount: -big(p.amount) });
    await tx.payout.update({ where: { id: p.id }, data: { status: "FAILED", error: o.error.slice(0, 300), txHash: o.txHash } });
  }
  await post(tx, { key: `out:${row.id}`, kind: "out_failed", ref: row.id, block: o.block ?? null, entries });
}
export async function waitFor(id: string, ms = 10 * 60_000): Promise<OutboundTx> {
  const end = Date.now() + ms;
  for (;;) {
    const r = await db.outboundTx.findUniqueOrThrow({ where: { id } });
    if (r.status === "CONFIRMED" || r.status === "FAILED") return r;
    if (Date.now() > end) throw new Error(`outbound ${id} still pending`);
    await new Promise((f) => setTimeout(f, 1000));
  }
}
