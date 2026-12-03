import { cashbackTier, HYPE } from "@agorand/shared";
import { formatEther, parseEther } from "viem";
import type { Chain } from "./chain";
import { atomic, big, db, dec, lock, type Tx, UserError } from "./db";
import type { Env } from "./env";
import { A, owed, post, queuePayout } from "./ledger";
import { enqueue } from "./outbound";
import { alert, isPaused, saveSettings, settings } from "./settings";

/** Credits a confirmed deposit once. If reconciliation already booked that HYPE as unexplained surplus, it comes out of suspense. */
export async function creditDeposit(tx: Tx, o: { address: string; txHash: string; amount: bigint; block: bigint }): Promise<boolean> {
  await lock(tx, "recon");
  const made = await tx.deposit.createMany({ data: [{ txHash: o.txHash, address: o.address, amount: dec(o.amount), blockNumber: o.block }], skipDuplicates: true });
  if (!made.count) return false;
  const last = await tx.setting.findUnique({ where: { key: "reconBlock" } });
  const inSuspense = last !== null && BigInt(last.value as string) >= o.block && (await owed(tx, A.suspense)) >= o.amount;
  await post(tx, { key: `deposit:${o.txHash}`, kind: "deposit", block: o.block, entries: [{ account: inSuspense ? A.suspense : A.wallet, amount: o.amount }, { account: A.balance(o.address), amount: -o.amount }] });
  return true;
}
const MIN_PAYOUT = parseEther("0.001");
export async function withdraw(address: string, key: string, amount: bigint, kind: "withdraw" | "cashback") {
  if (await isPaused("payouts")) throw new UserError("Payouts are paused. Your balance is safe and you can withdraw when they resume.", 503);
  if (amount < MIN_PAYOUT) throw new UserError("Minimum payout is 0.001 HYPE");
  const cap = parseEther(String((await settings()).userDailyPayoutHype));
  return atomic(async (tx) => {
    await lock(tx, `cap:${address}`);
    const k = `${kind}:${address}:${key}`;
    const old = await tx.payout.findUnique({ where: { key: k } });
    if (old) return old;
    const day = await tx.payout.aggregate({ _sum: { amount: true }, where: { address, asset: HYPE, kind: { in: ["withdraw", "cashback"] }, status: { not: "FAILED" }, createdAt: { gte: new Date(Date.now() - 86_400_000) } } });
    if (big(day._sum.amount) + amount > cap) throw new UserError(`Daily limit is ${formatEther(cap)} HYPE per wallet`, 429);
    return queuePayout(tx, { key: k, address, amount, kind, from: kind === "withdraw" ? A.balance(address) : A.cashback(address) });
  });
}
/** QUEUED payouts become outbound transactions. The outbound key is the payout id, so there is at most one per payout. */
export async function dispatchPayouts(chain: Chain) {
  if ((await isPaused("payouts")) || (await chain.ready())) return;
  for (const p of await db.payout.findMany({ where: { status: "QUEUED" }, orderBy: { createdAt: "asc" }, take: 50 })) {
    await atomic(async (tx) => {
      await lock(tx, `payout:${p.id}`);
      const hit = await tx.payout.updateMany({ where: { id: p.id, status: "QUEUED" }, data: { status: "SENDING" } });
      if (hit.count) await enqueue(tx, { key: `payout:${p.id}`, ...chain.payoutTarget(p.asset, p.to, big(p.amount)), meta: { kind: "PAYOUT", payoutId: p.id } });
    });
  }
}
/** Compares the wallet with the ledger at one block. A shortfall pauses everything that moves money. */
export async function reconcile(chain: Chain, env: Env): Promise<boolean> {
  const block = await chain.reconBlock();
  if (chain.mode === "live" && block === null) return true;
  // A mined but unposted transaction would look like drift, so wait for the sender to settle.
  if (await db.outboundTx.findFirst({ where: chain.mode === "live" ? { status: "SIGNED" } : { status: "QUEUED", kind: "SWAP" } })) return true;
  const assets = (await db.$queryRaw<{ asset: string }[]>`SELECT DISTINCT asset FROM "LedgerEntry" WHERE account = ${A.wallet}`).map((r) => r.asset);
  if (!assets.includes(HYPE)) assets.push(HYPE);
  let allOk = true;
  for (const asset of assets) {
    const res = await atomic(async (tx) => {
      await lock(tx, "recon");
      const sum = block === null
        ? await tx.$queryRaw<{ s: string }[]>`SELECT COALESCE(SUM(amount), 0)::text AS s FROM "LedgerEntry" WHERE account = ${A.wallet} AND asset = ${asset}`
        : await tx.$queryRaw<{ s: string }[]>`SELECT COALESCE(SUM(e.amount), 0)::text AS s FROM "LedgerEntry" e JOIN "LedgerTx" t ON t.id = e."txId" WHERE e.account = ${A.wallet} AND e.asset = ${asset} AND (t."blockNumber" IS NULL OR t."blockNumber" <= ${block})`;
      const ledger = BigInt(sum[0]?.s ?? "0");
      const onchain = await chain.balance(asset, env.COMPANY_WALLET_ADDRESS, block ?? undefined);
      const ok = onchain >= ledger;
      await tx.recon.create({ data: { block, asset, onchain: dec(onchain), ledger: dec(ledger), ok } });
      // Anyone can send HYPE or tokens to the wallet, so a surplus is parked in suspense instead of stopping the platform.
      if (onchain > ledger) await post(tx, { key: `surplus:${asset}:${block ?? Date.now()}`, kind: "surplus", block, entries: [{ account: A.wallet, asset, amount: onchain - ledger }, { account: A.suspense, asset, amount: ledger - onchain }] });
      if (block !== null && asset === HYPE) await tx.setting.upsert({ where: { key: "reconBlock" }, create: { key: "reconBlock", value: block.toString() }, update: { value: block.toString() } });
      return { ok, onchain, ledger };
    });
    if (!res.ok) {
      allOk = false;
      const s = await settings();
      if (!s.pause.payouts || !s.pause.index || !s.pause.private) await saveSettings({ ...s, pause: { ...s.pause, payouts: true, index: true, private: true } });
      await alert("critical", `Reconciliation drift on ${asset}: wallet is ${formatEther(res.ledger - res.onchain)} below the ledger. Payouts, index and private window are paused.`);
    }
  }
  return allOk;
}
export const tierOf = async (chain: Chain, a: string) => { const b = await chain.agorandBalance(a); return { ...cashbackTier(b), balance: b }; };
