import { HYPE, type IndexDto, INDEX_SHARE, priceOf, proRata, WAD } from "@agorand/shared";
import type { IndexOp, Token } from "@prisma/client";
import type { Chain } from "./chain";
import { atomic, big, db, dec, json, lock, type Tx, UserError } from "./db";
import { A, move, owed, post, spend, totalShares } from "./ledger";
import { alert, isPaused, settings } from "./settings";
import { holderRows, poolAddresses, tokenDtos } from "./ingest";
import { publish } from "./bus";

interface Holding { token: Token; qty: bigint; low: bigint; high: bigint; spot: bigint }
/** 30 minute time-weighted price. Deposits use the higher of spot and TWAP, the displayed NAV the lower, so a pumped candle cannot mint cheap shares. */
async function twap(t: Token): Promise<number> {
  const end = Date.now(), start = end - 1_800_000;
  const [prev, rows] = await Promise.all([
    db.swap.findFirst({ where: { tokenId: t.id, orphaned: false, ts: { lt: new Date(start) } }, orderBy: { ts: "desc" } }),
    db.swap.findMany({ where: { tokenId: t.id, orphaned: false, ts: { gte: new Date(start) } }, orderBy: { ts: "asc" }, select: { ts: true, priceHype: true } }),
  ]);
  let p = prev?.priceHype ?? rows[0]?.priceHype ?? t.priceHype, at = start, sum = 0;
  for (const r of rows) { sum += p * (r.ts.getTime() - at); at = r.ts.getTime(); p = r.priceHype; }
  return (sum + p * (end - at)) / (end - start);
}
export async function holdings(): Promise<Holding[]> {
  const rows = await db.$queryRaw<{ asset: string; q: string }[]>`SELECT asset, (-SUM(amount))::text AS q FROM "LedgerEntry" WHERE account = ${A.index} AND asset NOT IN (${HYPE}, ${INDEX_SHARE}) GROUP BY 1 HAVING -SUM(amount) > 0`;
  const tokens = await db.token.findMany({ where: { address: { in: rows.map((r) => r.asset) } } });
  return Promise.all(tokens.map(async (token) => {
    const qty = BigInt(rows.find((r) => r.asset === token.address)?.q ?? "0");
    const spot = priceOf(big(token.reserveHype), big(token.reserveToken));
    const tw = await twap(token);
    const val = (p: number) => (qty * BigInt(Math.round(p * 1e24))) / 10n ** 24n;
    return { token, qty, spot: val(spot), low: val(Math.min(spot, tw)), high: val(Math.max(spot, tw)) };
  }));
}
export async function nav() {
  const [h, cash] = await Promise.all([holdings(), owed(db, A.index)]);
  const shares = await totalShares(db);
  const sum = (k: "low" | "high") => h.reduce((a, x) => a + x[k], cash);
  return { holdings: h, cash, shares, low: sum("low"), high: sum("high") };
}
export async function pickTargets(): Promise<{ token: Token; score: number }[]> {
  const s = (await settings()).index;
  const live = await db.token.findMany({ where: { status: "LIVE", hidden: false, flagged: false, launchedAt: { lte: new Date(Date.now() - s.minAgeHours * 3_600_000) } } });
  const dtos = await tokenDtos(live);
  const holders = await holderRows(live.map((t) => t.id));
  const ok = dtos.filter((d) => {
    const hs = holders.filter((h) => h.tokenId === d.id && !poolAddresses.has(h.address));
    const top = Number(hs[0]?.amount ?? 0) / 1e27;
    return d.liquidityHype >= s.minLiquidityHype && d.holders >= s.minHolders && top * 10_000 <= s.maxTopHolderBps;
  });
  const rank = (f: (d: (typeof ok)[number]) => number) => { const o = [...ok].sort((a, b) => f(a) - f(b)); return (d: (typeof ok)[number]) => (o.indexOf(d) + 1) / ok.length; };
  const [v, h, l, a] = [rank((d) => d.volume24h), rank((d) => d.holders), rank((d) => d.liquidityHype), rank((d) => -d.launchedAt)];
  return ok.map((d) => ({ token: live.find((t) => t.id === d.id) as Token, score: 0.4 * v(d) + 0.25 * h(d) + 0.25 * l(d) + 0.1 * a(d) })).sort((x, y) => y.score - x.score).slice(0, s.size);
}

export async function requestDeposit(address: string, key: string, amount: bigint) {
  if (await isPaused("index")) throw new UserError("The index is paused", 503);
  if (amount < WAD / 100n) throw new UserError("Minimum deposit is 0.01 HYPE");
  return atomic(async (tx) => {
    const k = `${address}:${key}`;
    const old = await tx.indexOp.findUnique({ where: { key: k } });
    if (old) return old;
    await spend(tx, { key: `index:dep:${k}`, kind: "index_deposit", from: A.balance(address), to: A.indexPending, amount });
    return tx.indexOp.create({ data: { key: k, address, kind: "DEPOSIT", amount: dec(amount) } });
  });
}
export async function requestWithdraw(address: string, key: string, shares: bigint) {
  if (await isPaused("index")) throw new UserError("The index is paused", 503);
  return atomic(async (tx) => {
    const k = `${address}:${key}`;
    const old = await tx.indexOp.findUnique({ where: { key: k } });
    if (old) return old;
    const op = await tx.indexOp.create({ data: { key: k, address, kind: "WITHDRAW", amount: dec(shares) } });
    await spend(tx, { key: `index:wd:${k}`, kind: "index_withdraw_lock", ref: op.id, from: A.shares(address), to: A.sharesLocked(op.id), amount: shares, asset: INDEX_SHARE });
    return op;
  });
}
export const requestRebalance = (day = new Date().toISOString().slice(0, 10)) => db.indexOp.createMany({ data: [{ key: `rebalance:${day}`, kind: "REBALANCE" }], skipDuplicates: true });

/** Trade with retries. Each attempt has its own key, and a finished attempt is reused after a restart. */
async function trade(chain: Chain, op: string, token: Token, isBuy: boolean, amountIn: bigint): Promise<bigint> {
  const maxBps = BigInt((await settings()).index.maxSlippageBps);
  for (let n = 0; n < 20; n++) {
    const key = `index:${op}:${isBuy ? "buy" : "sell"}:${token.id}:${n}`;
    const old = await db.outboundTx.findUnique({ where: { key } });
    if (old?.status === "FAILED") continue;
    const q = old ? null : await chain.quote(await db.token.findUniqueOrThrow({ where: { id: token.id } }), isBuy, amountIn);
    if (q && isBuy && BigInt(q.impactBps) > maxBps) throw new Error(`${token.symbol}: price impact too high`);
    const r = await chain.companySwap({ key, token, isBuy, amountIn, minOut: q ? (q.out * 98n) / 100n : 0n, account: A.index });
    if (r.ok) return r.out;
    throw new Error(`${token.symbol}: ${r.error}`); // next run of the op tries a new key
  }
  throw new Error(`${token.symbol}: too many failed attempts`);
}
const plan = async <T>(op: IndexOp, make: () => Promise<T>): Promise<T> => {
  if (op.plan) return op.plan as unknown as T;
  const p = await make();
  await db.indexOp.update({ where: { id: op.id }, data: { plan: json(p) } });
  return JSON.parse(JSON.stringify(p, (_, x: unknown) => (typeof x === "bigint" ? x.toString() : x))) as T;
};
const finish = (tx: Tx, id: string, result: unknown) => tx.indexOp.update({ where: { id }, data: { status: "DONE", error: null, doneAt: new Date(), result: json(result) } });

async function runDeposit(op: IndexOp) {
  await atomic(async (tx) => {
    await lock(tx, A.index);
    const n = await nav();
    const amount = big(op.amount);
    const shares = n.shares === 0n || n.high === 0n ? amount : (amount * n.shares) / n.high;
    if (shares === 0n) throw new Error("deposit too small");
    const address = op.address ?? "";
    await post(tx, { key: `index:mint:${op.id}`, kind: "index_mint", ref: op.id, entries: [...move(A.indexPending, A.index, amount), { account: A.sharesSupply, asset: INDEX_SHARE, amount: shares }, { account: A.shares(address), asset: INDEX_SHARE, amount: -shares }] });
    await finish(tx, op.id, { shares });
  });
}
/** Sells the withdrawer's exact slice and pays the real proceeds, so other holders never subsidise an exit. */
async function runWithdraw(chain: Chain, op: IndexOp) {
  const p = await plan(op, async () => {
    const n = await nav();
    const s = big(op.amount);
    return { cash: ((n.cash * s) / n.shares).toString(), sells: n.holdings.map((h) => ({ id: h.token.id, qty: ((h.qty * s) / n.shares).toString() })).filter((x) => x.qty !== "0") };
  });
  let out = BigInt(p.cash);
  for (const s of p.sells) out += await trade(chain, op.id, await db.token.findUniqueOrThrow({ where: { id: s.id } }), false, BigInt(s.qty));
  await atomic(async (tx) => {
    const shares = big(op.amount);
    await post(tx, { key: `index:burn:${op.id}`, kind: "index_burn", ref: op.id, entries: [...move(A.index, A.balance(op.address ?? ""), out), { account: A.sharesLocked(op.id), asset: INDEX_SHARE, amount: shares }, { account: A.sharesSupply, asset: INDEX_SHARE, amount: -shares }] });
    await finish(tx, op.id, { hype: out });
  });
}
async function runRebalance(chain: Chain, op: IndexOp) {
  const p = await plan(op, async () => {
    const [n, picks] = [await nav(), await pickTargets()];
    const weights = proRata(10_000n, picks.map((x) => BigInt(Math.round(x.score * 1e6))));
    const sells: { id: string; qty: string }[] = [], buys: { id: string; hype: string }[] = [];
    for (const h of n.holdings) {
      const i = picks.findIndex((x) => x.token.id === h.token.id);
      const want = i < 0 ? 0n : (n.low * (weights[i] ?? 0n) * 97n) / 1_000_000n;
      if (h.low > (want * 110n) / 100n && h.low > 0n) sells.push({ id: h.token.id, qty: ((h.qty * (h.low - want)) / h.low).toString() });
    }
    picks.forEach((x, i) => {
      const want = (n.low * (weights[i] ?? 0n) * 97n) / 1_000_000n; // 3% stays in cash for fees and exits
      const have = n.holdings.find((h) => h.token.id === x.token.id)?.low ?? 0n;
      if (want > (have * 110n) / 100n && want - have > WAD / 1000n) buys.push({ id: x.token.id, hype: (want - have).toString() });
    });
    return { sells, buys, targets: picks.map((x, i) => ({ tokenId: x.token.id, weightBps: Number(weights[i] ?? 0n) })), note: picks.length ? picks.map((x) => x.token.symbol).join(", ") : "No token passes the filters, staying in HYPE" };
  });
  const skipped: string[] = [];
  let trades = 0;
  const attempt = async (id: string, isBuy: boolean, amt: bigint) => {
    try { await trade(chain, op.id, await db.token.findUniqueOrThrow({ where: { id } }), isBuy, amt); trades++; } catch (e) { const m = e instanceof Error ? e.message : "error"; if (/pending/.test(m)) throw e; skipped.push(m); }
  };
  for (const s of p.sells) await attempt(s.id, false, BigInt(s.qty));
  for (const b of p.buys) {
    const done = await db.outboundTx.findFirst({ where: { key: { startsWith: `index:${op.id}:buy:${b.id}:` }, status: { not: "FAILED" } } });
    const cash = await owed(db, A.index);
    const amt = BigInt(b.hype) < cash ? BigInt(b.hype) : cash;
    if (done || amt > 0n) await attempt(b.id, true, done ? big(done.value) : amt);
  }
  await atomic(async (tx) => {
    await tx.indexTarget.deleteMany({});
    await tx.indexTarget.createMany({ data: p.targets });
    await finish(tx, op.id, { trades, skipped, note: p.note });
  });
}
let busy = false;
export async function indexTick(chain: Chain) {
  if (busy || (await isPaused("index"))) return;
  busy = true;
  try {
    for (;;) {
      const op = await db.indexOp.findFirst({ where: { status: "QUEUED", OR: [{ error: null }, { doneAt: { lt: new Date(Date.now() - 300_000) } }] }, orderBy: { createdAt: "asc" } });
      if (!op) break;
      try {
        if (op.kind === "DEPOSIT") await runDeposit(op);
        else if (op.kind === "WITHDRAW") await runWithdraw(chain, op);
        else await runRebalance(chain, op);
        publish({ type: "update", topic: "index" });
      } catch (e) {
        const m = e instanceof Error ? e.message : "error";
        await db.indexOp.update({ where: { id: op.id }, data: { error: m.slice(0, 300), doneAt: new Date() } });
        await alert("warn", `Index ${op.kind.toLowerCase()} ${op.id} will retry: ${m}`);
      }
    }
  } finally { busy = false; }
}
export async function snapshotNav() {
  const n = await nav();
  if (n.shares > 0n) await db.indexNav.create({ data: { nav: dec(n.low), share: dec((n.low * WAD) / n.shares) } });
}
export async function indexDto(address: string | null): Promise<IndexDto> {
  const n = await nav();
  const [targets, hist, reb, ops, my] = await Promise.all([
    db.indexTarget.findMany(), db.indexNav.findMany({ orderBy: { ts: "desc" }, take: 500 }), db.indexOp.findMany({ where: { kind: "REBALANCE", status: "DONE" }, orderBy: { createdAt: "desc" }, take: 20 }),
    address ? db.indexOp.findMany({ where: { address }, orderBy: { createdAt: "desc" }, take: 20 }) : [], address ? owed(db, A.shares(address), INDEX_SHARE) : 0n,
  ]);
  const names = await db.token.findMany({ where: { id: { in: targets.map((t) => t.tokenId) } } });
  const all = [...n.holdings.map((h) => ({ t: h.token, v: h.low })), ...names.filter((t) => !n.holdings.some((h) => h.token.id === t.id)).map((t) => ({ t, v: 0n }))];
  return {
    navWei: n.low.toString(), sharePriceWei: (n.shares ? (n.low * WAD) / n.shares : WAD).toString(), totalSharesWei: n.shares.toString(), cashWei: n.cash.toString(),
    holdings: all.map(({ t, v }) => ({ token: t.address ?? "", symbol: t.symbol, imageUrl: t.imageUrl, valueWei: v.toString(), weightPct: n.low ? (Number(v) / Number(n.low)) * 100 : 0, targetPct: (targets.find((x) => x.tokenId === t.id)?.weightBps ?? 0) / 100 })).sort((a, b) => b.weightPct - a.weightPct),
    nav: hist.reverse().map((x) => ({ t: x.ts.getTime(), v: Number(x.share) / 1e18 })),
    rebalances: reb.map((r) => { const x = r.result as { note?: string; trades?: number } | null; return { id: r.id, ts: r.createdAt.getTime(), note: x?.note ?? "", trades: x?.trades ?? 0 }; }),
    my: address ? { sharesWei: my.toString(), valueWei: (n.shares ? (n.low * my) / n.shares : 0n).toString(), pending: ops.filter((o) => o.status === "QUEUED").length } : null,
    ops: ops.map((o) => ({ id: o.id, kind: o.kind, status: o.status, amountWei: o.amount.toFixed(0), ts: o.createdAt.getTime() })),
  };
}
