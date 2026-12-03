import { type Curve, currentFee, type PrivateDto, proRata, swapExactIn } from "@agorand/shared";
import { parseEther } from "viem";
import { type Chain, feeState } from "./chain";
import { atomic, big, db, dec, lock, UserError } from "./db";
import { A, move, post, queuePayout, spend } from "./ledger";
import { alert, isPaused, settings } from "./settings";
import { publish } from "./bus";

export async function commitPrivate(address: string, tokenId: string, key: string, amount: bigint) {
  if (await isPaused("private")) throw new UserError("Private launches are paused", 503);
  const caps = (await settings()).privateWindow;
  await atomic(async (tx) => {
    await lock(tx, `round:${tokenId}`);
    const r = await tx.privateRound.findUnique({ where: { tokenId }, include: { commits: true } });
    const k = `private:${tokenId}:${address}:${key}`;
    if (await tx.ledgerTx.findUnique({ where: { key: k } })) return;
    if (!r || r.status !== "OPEN" || r.closesAt <= new Date()) throw new UserError("This private window has closed", 409);
    const mine = r.commits.find((c) => c.address === address);
    if (big(mine?.amount) + amount > parseEther(String(caps.maxPerWalletHype))) throw new UserError(`Cap is ${caps.maxPerWalletHype} HYPE per wallet`);
    if (r.commits.reduce((a, c) => a + big(c.amount), amount) > parseEther(String(caps.maxTotalHype))) throw new UserError("The window is full");
    await spend(tx, { key: k, kind: "private_commit", ref: tokenId, from: A.balance(address), to: A.private(tokenId), amount });
    await tx.privateCommit.upsert({ where: { tokenId_address: { tokenId, address } }, create: { key: k, tokenId, address, amount: dec(amount) }, update: { amount: { increment: dec(amount) } } });
  });
  publish({ type: "update", topic: "private" });
}
/** One pooled buy per round, so everyone gets the same price. If it cannot fill before the public open, everyone is refunded. */
export async function privateTick(chain: Chain) {
  const rounds = await db.privateRound.findMany({ where: { OR: [{ status: "EXECUTING" }, { status: "OPEN", closesAt: { lte: new Date() } }] }, include: { token: true, commits: true } });
  await Promise.all(rounds.map(async (r0) => {
    await atomic(async (tx) => { await lock(tx, `round:${r0.tokenId}`); await tx.privateRound.updateMany({ where: { tokenId: r0.tokenId, status: "OPEN" }, data: { status: "EXECUTING" } }); });
    const commits = await db.privateCommit.findMany({ where: { tokenId: r0.tokenId }, orderBy: { id: "asc" } });
    const total = commits.reduce((a, c) => a + big(c.amount), 0n);
    const token = r0.token;
    const key = `private:${r0.tokenId}`;
    let got: bigint | null = null, error: string | null = null;
    const existing = await db.outboundTx.findUnique({ where: { key } });
    if (total === 0n) error = "No commits";
    else if (!existing && (await isPaused("private"))) error = "Paused by admin";
    else if (!existing && (token.openAt?.getTime() ?? 0) - Date.now() < 3000) error = "Missed the window";
    else {
      // The hook blocks public trades, so the pool is untouched and the fill can be computed exactly. The v4 quoter would
      // revert here. The 1% limit also makes the buy revert if it somehow lands after the open, when the 25% fee applies.
      const c = token.curve as unknown as Curve;
      const fee = currentFee(c, feeState(token), true, Math.floor(Date.now() / 1000));
      const want = swapExactIn(big(token.reserveHype), big(token.reserveToken), true, total, fee, c.baseFee).out;
      const r = await chain.companySwap({ key, token, isBuy: true, amountIn: total, minOut: (want * 99n) / 100n, account: A.private(r0.tokenId) });
      if (r.ok) got = r.out; else error = r.error;
    }
    await atomic(async (tx) => {
      await lock(tx, `round:${r0.tokenId}`);
      const r = await tx.privateRound.findUniqueOrThrow({ where: { tokenId: r0.tokenId } });
      if (r.status !== "EXECUTING") return;
      if (got === null) {
        for (const c of commits) {
          await post(tx, { key: `private:refund:${c.id}`, kind: "private_refund", ref: r0.tokenId, entries: move(A.private(r0.tokenId), A.balance(c.address), big(c.amount)) });
          await tx.privateCommit.update({ where: { id: c.id }, data: { status: "REFUNDED", refund: c.amount } });
        }
        await tx.privateRound.update({ where: { tokenId: r0.tokenId }, data: { status: "REFUNDED", error } });
        return;
      }
      const fills = proRata(got, commits.map((c) => big(c.amount)));
      for (const [i, c] of commits.entries()) await tx.privateCommit.update({ where: { id: c.id }, data: { status: "CLAIMABLE", tokens: dec(fills[i] ?? 0n) } });
      await tx.privateRound.update({ where: { tokenId: r0.tokenId }, data: { status: "FILLED", spent: dec(total), received: dec(got) } });
    });
    if (error && total > 0n) await alert("warn", `Private round ${token.symbol} refunded: ${error}`);
    publish({ type: "update", topic: "private" });
  }));
}
export async function claimPrivate(address: string, tokenId: string, to: string) {
  if (await isPaused("payouts")) throw new UserError("Payouts are paused", 503);
  return atomic(async (tx) => {
    await lock(tx, `round:${tokenId}`);
    const c = await tx.privateCommit.findUnique({ where: { tokenId_address: { tokenId, address } }, include: { round: { include: { token: true } } } });
    if (!c || (c.status !== "CLAIMABLE" && c.status !== "CLAIMED")) throw new UserError("Nothing to claim yet", 409);
    if ((c.round.token.openAt?.getTime() ?? 0) > Date.now()) throw new UserError("Tokens unlock when the private window ends", 425);
    const key = `private:claim:${c.id}`;
    const prev = await tx.payout.findMany({ where: { key: { startsWith: key } } });
    const ok = prev.find((p) => p.status !== "FAILED");
    if (ok) return ok;
    const asset = c.round.token.address ?? "";
    await tx.privateCommit.update({ where: { id: c.id }, data: { status: "CLAIMED" } });
    return queuePayout(tx, { key: `${key}:${prev.length}`, address, to, asset, amount: big(c.tokens), kind: "private_claim", from: A.private(tokenId) });
  });
}
export async function privateDtos(address: string | null): Promise<PrivateDto[]> {
  const caps = (await settings()).privateWindow;
  const rows = await db.privateRound.findMany({ include: { token: true, commits: true }, orderBy: { closesAt: "desc" }, take: 100 });
  return rows.filter((r) => !r.token.hidden).map((r) => {
    const m = address ? r.commits.find((c) => c.address === address) : undefined;
    return { tokenId: r.tokenId, token: r.token.address ?? "", symbol: r.token.symbol, name: r.token.name, imageUrl: r.token.imageUrl, closesAt: r.closesAt.getTime(), openAt: r.token.openAt?.getTime() ?? 0, status: r.status as PrivateDto["status"], totalWei: r.commits.reduce((a, c) => a + big(c.amount), 0n).toString(), commits: r.commits.length, capPerWalletHype: caps.maxPerWalletHype, capTotalHype: caps.maxTotalHype, my: m ? { amountWei: m.amount.toFixed(0), tokensWei: m.tokens.toFixed(0), refundWei: m.refund.toFixed(0), status: m.status } : null };
  });
}
