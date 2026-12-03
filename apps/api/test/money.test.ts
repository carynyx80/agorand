import { cashbackTier, HYPE, INDEX_SHARE, splitFee } from "@agorand/shared";
import { beforeEach, describe, expect, it } from "vitest";
import { dec } from "../src/db";
import { loadEnv } from "../src/env";
import { orphanAfter } from "../src/indexer";
import { indexTick, nav, pickTargets, requestDeposit, requestRebalance, requestWithdraw } from "../src/indexfund";
import { A, owed, post } from "../src/ledger";
import { creditDeposit, dispatchPayouts, reconcile, withdraw } from "../src/money";
import { claimPrivate, commitPrivate, privateTick } from "../src/private";
import { initSettings, saveSettings, settings } from "../src/settings";
import { bidStream, buyStream, listStream, payStreams, settleAuctions } from "../src/streams";
import { atomic, buy, chain, db, drain, E, env, invariants, launch, reset, uid, user, wallet } from "./helpers";

beforeEach(reset);
const bal = (a: string) => owed(db, A.balance(a));

describe("ledger", () => {
  it("rejects unbalanced posts, in code and in the database", async () => {
    await expect(atomic((tx) => post(tx, { key: "x", kind: "t", entries: [{ account: "a", amount: 1n }] }))).rejects.toThrow(/unbalanced/);
    await expect(atomic(async (tx) => { const t = await tx.ledgerTx.create({ data: { key: "y", kind: "t" } }); await tx.ledgerEntry.create({ data: { txId: t.id, account: "a", asset: HYPE, amount: dec(5n) } }); })).rejects.toThrow();
  });
  it("is append-only and idempotent", async () => {
    const entries = [{ account: "a", amount: 1n }, { account: "b", amount: -1n }];
    expect(await atomic((tx) => post(tx, { key: "k", kind: "t", entries }))).toBe(true);
    expect(await atomic((tx) => post(tx, { key: "k", kind: "t", entries }))).toBe(false);
    expect(await db.ledgerEntry.count()).toBe(2);
    await expect(db.ledgerEntry.deleteMany({})).rejects.toThrow(/append-only/);
    await expect(db.ledgerTx.updateMany({ data: { kind: "z" } })).rejects.toThrow(/append-only/);
  });
});

describe("deposits and payouts", () => {
  it("credits a deposit hash once, even when submitted in parallel", async () => {
    const a = wallet();
    await db.paperBalance.create({ data: { address: env.COMPANY_WALLET_ADDRESS, asset: HYPE, amount: dec(E(3)) } });
    const d = { address: a, txHash: `0x${"1".repeat(64)}`, amount: E(3), block: 5n };
    const r = await Promise.all(Array.from({ length: 8 }, () => atomic((tx) => creditDeposit(tx, d))));
    expect(r.filter(Boolean)).toHaveLength(1);
    expect(await bal(a)).toBe(E(3));
    await invariants();
  });
  it("never pays twice: same key, parallel requests, repeated dispatch and sender runs", async () => {
    const a = await user(10);
    const key = uid();
    await Promise.all(Array.from({ length: 6 }, () => withdraw(a, key, E(6), "withdraw").catch(() => null)));
    await Promise.all(Array.from({ length: 5 }, () => withdraw(a, uid(), E(3), "withdraw").catch(() => null)));
    await Promise.all([dispatchPayouts(chain), dispatchPayouts(chain), dispatchPayouts(chain)]);
    await Promise.all([chain.senderTick(), chain.senderTick(), chain.senderTick()]);
    await drain();
    await drain();
    expect(await db.payout.count({ where: { status: "CONFIRMED" } })).toBe(2);
    expect(await chain.balance(HYPE, a)).toBe(E(999));
    expect(await bal(a)).toBe(E(1));
    await invariants();
  });
  it("enforces the daily cap and the pause switch", async () => {
    const a = await user(900);
    await expect(withdraw(a, uid(), E(501), "withdraw")).rejects.toThrow(/Daily limit/);
    const s = await settings();
    await saveSettings({ ...s, pause: { ...s.pause, all: true } });
    await expect(withdraw(a, uid(), E(1), "withdraw")).rejects.toThrow(/paused/);
  });
  it("pauses payouts, index and private window when the wallet is short", async () => {
    await user(10);
    await db.paperBalance.update({ where: { address_asset: { address: env.COMPANY_WALLET_ADDRESS, asset: HYPE } }, data: { amount: { decrement: dec(1n) } } });
    expect(await reconcile(chain, env)).toBe(false);
    expect((await settings()).pause).toMatchObject({ payouts: true, index: true, private: true });
    expect(await db.alert.count({ where: { level: "critical" } })).toBe(1);
  });
  it("parks an unexplained surplus in suspense instead of calling it revenue", async () => {
    await user(10);
    await db.paperBalance.update({ where: { address_asset: { address: env.COMPANY_WALLET_ADDRESS, asset: HYPE } }, data: { amount: { increment: dec(7n) } } });
    expect(await reconcile(chain, env)).toBe(true);
    expect(await owed(db, A.suspense)).toBe(7n);
    expect(await owed(db, A.platform)).toBe(0n);
  });
});

describe("fees and cashback", () => {
  it("splits the sniper fee between creator, trader and platform", async () => {
    const t = await launch();
    const a = await user();
    await buy(a, t.id, 4);
    const fee = E(1); // 25% of 4 HYPE
    const s = splitFee(fee, 4000, 2000, cashbackTier(0n).shareBps);
    expect(await owed(db, A.stream(t.creator))).toBe(s.creator);
    expect(await owed(db, A.cashback(a))).toBe(s.cashback);
    expect(s.cashback).toBe(E("0.05"));
    expect(cashbackTier(E(1_000_000)).name).toBe("Gold");
    expect(cashbackTier(E(1_000_000) - 1n).name).toBe("Silver");
    await withdraw(a, uid(), s.cashback, "cashback");
    await drain();
    expect(await owed(db, A.cashback(a))).toBe(0n);
    await invariants();
  });
  it("replaying a trade key does not trade again", async () => {
    const t = await launch();
    const a = await user();
    const o = { key: uid(), tokenId: t.id, trader: a, isBuy: true, amountIn: E(1), minOut: 0n };
    const r = await Promise.all([chain.swap(o), chain.swap(o), chain.swap(o)]);
    expect(new Set(r.map((x) => x.tokenAmount)).size).toBe(1);
    expect(await db.swap.count()).toBe(1);
    await invariants();
  });
  it("reorg reverses fees with new entries and restores reserves", async () => {
    const t = await launch();
    const a = await user();
    await buy(a, t.id, 2);
    expect(await orphanAfter(0n)).toBe(1);
    expect(await owed(db, A.cashback(a))).toBe(0n);
    expect(await owed(db, A.stream(t.creator))).toBe(0n);
    expect((await db.token.findUniqueOrThrow({ where: { id: t.id } })).reserveHype.toFixed(0)).toBe(E(50).toString());
    expect(await db.ledgerTx.count({ where: { kind: "swap_fee" } })).toBe(1);
  });
});

describe("fee streams", () => {
  it("fixed sale pays the creator, then fees go to the buyer for the period only", async () => {
    const t = await launch({ stream: { days: 7, price: E(2) } });
    const [b, c, tr] = [await user(5), await user(5), await user()];
    const l = await db.streamListing.findFirstOrThrow();
    const r = await Promise.allSettled([buyStream(b, l.id, uid()), buyStream(c, l.id, uid())]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    const owner = (await db.streamListing.findFirstOrThrow()).buyer as string;
    expect(await owed(db, A.stream(t.creator))).toBe(E(2));
    await buy(tr, t.id, 4);
    expect(await owed(db, A.stream(owner))).toBe(E("0.4"));
    await expect(listStream(t.creator, { key: uid(), token: t.address ?? "", days: 7, kind: "FIXED", price: E(1), auctionHours: 24 })).rejects.toThrow(/already/);
    await db.streamListing.update({ where: { id: l.id }, data: { rightEnd: new Date() } });
    await new Promise((f) => setTimeout(f, 1100));
    await buy(tr, t.id, 4);
    expect(await owed(db, A.stream(owner))).toBe(E("0.4"));
    expect(await owed(db, A.stream(t.creator))).toBeGreaterThan(E(2));
    expect(await payStreams(1)).toBe(2);
    expect(await payStreams(1)).toBe(0);
    await drain();
    expect(await owed(db, A.stream(owner))).toBe(0n);
    await invariants();
  });
  it("auction refunds the outbid bidder and pays the seller once", async () => {
    const t = await launch();
    const [b, c] = [await user(10), await user(10)];
    const l = await listStream(t.creator, { key: uid(), token: t.address ?? "", days: 30, kind: "AUCTION", price: E(1), auctionHours: 1 });
    await bidStream(b, l.id, uid(), E(1));
    await expect(bidStream(c, l.id, uid(), E("1.01"))).rejects.toThrow(/Minimum/);
    const k = uid();
    await bidStream(c, l.id, k, E(2));
    await bidStream(c, l.id, k, E(2));
    expect(await bal(b)).toBe(E(10));
    expect(await bal(c)).toBe(E(8));
    await db.streamListing.update({ where: { id: l.id }, data: { endsAt: new Date(Date.now() - 1) } });
    await Promise.all([settleAuctions(), settleAuctions()]);
    expect(await owed(db, A.stream(t.creator))).toBe(E(2));
    await invariants();
  });
});

describe("index", () => {
  it("mints at NAV, rebalances into the basket, and pays real proceeds on exit", async () => {
    const s = await settings();
    await saveSettings({ ...s, index: { ...s.index, minHolders: 1, minAgeHours: 1, maxTopHolderBps: 10_000 } });
    const [t1, t2, small] = [await launch({ hype: 200, ageHours: 30 }), await launch({ hype: 100, ageHours: 30 }), await launch({ hype: 1, ageHours: 30 })];
    const tr = await user();
    for (const t of [t1, t2, small]) await buy(tr, t.id, 0.5);
    expect((await pickTargets()).map((x) => x.token.id)).not.toContain(small.id);
    const [a, b] = [await user(10), await user(10)];
    const key = uid();
    await Promise.all([requestDeposit(a, key, E(4)).catch(() => null), requestDeposit(a, key, E(4)).catch(() => null)]);
    await indexTick(chain);
    expect(await owed(db, A.shares(a), INDEX_SHARE)).toBe(E(4));
    await requestRebalance("d1");
    await requestRebalance("d1");
    await indexTick(chain);
    const n = await nav();
    expect(n.holdings).toHaveLength(2);
    expect(n.low).toBeGreaterThan(E("3.8"));
    expect(n.low).toBeLessThan(E(4));
    await requestDeposit(b, uid(), E(4));
    await indexTick(chain);
    const sb = await owed(db, A.shares(b), INDEX_SHARE);
    const m = await nav();
    expect((m.low * E(4)) / m.shares).toBeGreaterThanOrEqual(n.low - 5n); // the new deposit does not dilute the first holder
    await requestWithdraw(a, uid(), E(4));
    await expect(requestWithdraw(a, uid(), 1n)).rejects.toThrow(/Not enough/);
    await indexTick(chain);
    expect(await owed(db, A.shares(a), INDEX_SHARE)).toBe(0n);
    const back = (await bal(a)) - E(6);
    expect(back).toBeGreaterThan(E("3.7"));
    expect(back).toBeLessThan(E(4));
    await requestWithdraw(b, uid(), sb);
    await indexTick(chain);
    expect(await owed(db, A.index)).toBeLessThan(10n);
    await invariants();
  });
});

describe("private window", () => {
  it("one pooled fill, pro-rata, hidden until open, claimable once to a fresh wallet", async () => {
    const t = await launch({ privateMinutes: 10 });
    const [a, b] = [await user(10), await user(10)];
    await expect(buy(a, t.id, 1)).rejects.toThrow(/Private/);
    await commitPrivate(a, t.id, uid(), E(1));
    await commitPrivate(b, t.id, uid(), E(3));
    await expect(commitPrivate(b, t.id, uid(), E(3))).rejects.toThrow(/Cap/);
    await db.privateRound.update({ where: { tokenId: t.id }, data: { closesAt: new Date() } });
    await privateTick(chain);
    await privateTick(chain);
    const cs = await db.privateCommit.findMany({ orderBy: { amount: "asc" } });
    expect(await db.swap.count()).toBe(1);
    expect((await db.swap.findFirstOrThrow()).hookFeePips).toBe(10_000);
    expect(Math.abs(Number(cs[1]?.tokens) / Number(cs[0]?.tokens) - 3)).toBeLessThan(1e-9);
    const r = await db.privateRound.findFirstOrThrow();
    expect(Number(cs[0]?.tokens) + Number(cs[1]?.tokens)).toBe(Number(r.received));
    const fresh = wallet();
    await expect(claimPrivate(a, t.id, fresh)).rejects.toThrow(/unlock/);
    await db.token.update({ where: { id: t.id }, data: { openAt: new Date(Date.now() - 1000) } });
    await Promise.all([claimPrivate(a, t.id, fresh), claimPrivate(a, t.id, fresh), claimPrivate(a, t.id, wallet())]);
    await drain();
    expect((await chain.balance(t.address ?? "", fresh)).toString()).toBe(cs[0]?.tokens.toFixed(0));
    expect(await db.payout.count()).toBe(1);
    await invariants();
  });
  it("refunds everyone if the window was missed", async () => {
    const t = await launch({ privateMinutes: 10 });
    const a = await user(5);
    await commitPrivate(a, t.id, uid(), E(2));
    await db.privateRound.update({ where: { tokenId: t.id }, data: { closesAt: new Date() } });
    await db.token.update({ where: { id: t.id }, data: { openAt: new Date() } });
    await privateTick(chain);
    expect(await bal(a)).toBe(E(5));
    expect(await db.swap.count()).toBe(0);
    await invariants();
  });
});

describe("mode guards", () => {
  it("live mode needs every secret and address, and never prints values", () => {
    const base = { DATABASE_URL: "x", MODE: "live" };
    expect(() => loadEnv(base)).toThrow(/COMPANY_WALLET_PRIVATE_KEY/);
    try { loadEnv({ ...base, COMPANY_WALLET_PRIVATE_KEY: "super-secret-value" }); } catch (e) { expect(String(e)).not.toContain("super-secret-value"); }
    expect(() => loadEnv({ DATABASE_URL: "x", CREATOR_FEE_BPS: "9000" })).toThrow(/10000/);
    expect(loadEnv({ DATABASE_URL: "x" }).MODE).toBe("paper");
  });
  it("a paper database cannot be opened in live mode", async () => {
    await expect(initSettings({ ...env, MODE: "live" })).rejects.toThrow(/paper mode/);
  });
});
