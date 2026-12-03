import { randomBytes, randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import multipart from "@fastify/multipart";
import rateLimit from "@fastify/rate-limit";
import fstatic from "@fastify/static";
import websocket from "@fastify/websocket";
import { type AdminDto, type Candle, type Curve, currentFee, factoryAbi, HYPE, INDEX_SHARE, type LaunchDto, type LeaderDto, type ProfileDto, type QuoteDto, type StatsDto, type Status, type TokenDetail, V4, type WalletDto, zAddress, zAmount, zClaimPrivate, zHash, zKey, zLaunch, zListStream, zSettings, zSwap, zWei, zWithdraw } from "@agorand/shared";
import { put } from "@vercel/blob";
import type { Payout, Token } from "@prisma/client";
import Fastify, { type FastifyReply, type FastifyRequest } from "fastify";
import { Redis } from "ioredis";
import sharp from "sharp";
import { getAddress, keccak256, toHex } from "viem";
import { parseSiweMessage } from "viem/siwe";
import { z, ZodError } from "zod";
import { subscribe } from "./bus";
import { type Chain, feeState } from "./chain";
import { atomic, big, db, dec, lock, UserError } from "./db";
import type { Env } from "./env";
import { holderRows, poolAddresses, tokenDtos, tradeDto } from "./ingest";
import { indexerState } from "./indexer";
import { indexDto, requestDeposit, requestRebalance, requestWithdraw } from "./indexfund";
import { A, owed } from "./ledger";
import { LiveChain, makeClient } from "./live";
import { creditDeposit, reconcile, tierOf, withdraw } from "./money";
import { PaperChain } from "./paper";
import { hypeUsd, hypeUsdAt } from "./prices";
import { claimPrivate, commitPrivate, privateDtos } from "./private";
import { isPaused, saveSettings, settings } from "./settings";
import { bidStream, buyStream, cancelStream, listStream, streamDtos } from "./streams";

const COOKIE = "agorand_sid";
const WEEK = 7 * 86_400_000;
const payoutDto = (p: Payout) => ({ id: p.id, kind: p.kind, asset: p.asset, amountWei: p.amount.toFixed(0), status: p.status, txHash: p.txHash, ts: p.createdAt.getTime(), to: p.to, error: p.error });

export async function buildApp(env: Env, chain: Chain) {
  const app = Fastify({ logger: env.NODE_ENV === "production" ? { level: "warn", redact: ["req.headers.cookie", "req.headers.authorization"] } : false, trustProxy: true, bodyLimit: 1_000_000 });
  const paper = chain instanceof PaperChain ? chain : null;
  const client = makeClient(env);
  const uploads = resolve("uploads");
  await mkdir(uploads, { recursive: true });
  poolAddresses.add(env.V4_POOL_MANAGER.toLowerCase());
  await app.register(helmet, { contentSecurityPolicy: false, crossOriginResourcePolicy: { policy: "cross-origin" } });
  await app.register(cookie, { secret: env.SESSION_SECRET });
  await app.register(multipart, { limits: { fileSize: 4_000_000, files: 1 } });
  await app.register(rateLimit, { max: env.NODE_ENV === "test" ? 100_000 : 400, timeWindow: "1 minute", ...(env.REDIS_URL ? { redis: new Redis(env.REDIS_URL) } : {}) });
  await app.register(fstatic, { root: uploads, prefix: "/uploads/", maxAge: "365d", immutable: true });
  await app.register(websocket);
  const strict = { config: { rateLimit: { max: env.NODE_ENV === "test" ? 100_000 : 30, timeWindow: "1 minute" } } };

  app.setErrorHandler((e: Error & { statusCode?: number }, _req, reply) => {
    if (e instanceof UserError) return reply.status(e.status).send({ error: e.message });
    if (e instanceof ZodError) return reply.status(400).send({ error: e.issues[0]?.message ?? "Invalid input", field: e.issues[0]?.path.join(".") });
    if (e.statusCode && e.statusCode < 500) return reply.status(e.statusCode).send({ error: e.statusCode === 429 ? "Too many requests. Wait a minute." : e.message });
    console.error("[api]", e.message);
    return reply.status(500).send({ error: "Something went wrong on our side. Please try again." });
  });
  // Cookie auth needs an origin check on every write.
  app.addHook("onRequest", async (req) => {
    if (req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return;
    const o = req.headers.origin;
    if (o && new URL(o).host !== env.SIWE_DOMAIN) throw new UserError("Bad origin", 403);
  });

  // ---- sessions
  const session = async (req: FastifyRequest) => {
    const raw = req.cookies[COOKIE];
    const un = raw ? req.unsignCookie(raw) : null;
    if (!un?.valid || !un.value) return null;
    const s = await db.session.findUnique({ where: { id: un.value } });
    return s && s.expiresAt > new Date() ? s : null;
  };
  const viewer = async (req: FastifyRequest) => (await session(req))?.address ?? null;
  const user = async (req: FastifyRequest) => { const a = await viewer(req); if (!a) throw new UserError("Sign in with your wallet first", 401); return a; };
  const admin = async (req: FastifyRequest) => { const a = await user(req); if (!env.ADMIN_WALLETS.includes(a)) throw new UserError("Admins only", 403); return a; };
  const setCookie = (r: FastifyReply, id: string) => r.setCookie(COOKIE, id, { path: "/", httpOnly: true, sameSite: "lax", secure: env.NODE_ENV === "production", signed: true, maxAge: WEEK / 1000 });
  const newSession = (address: string | null) => db.session.create({ data: { id: randomBytes(32).toString("hex"), nonce: randomBytes(16).toString("hex"), address, expiresAt: new Date(Date.now() + (address ? WEEK : 600_000)) } });

  app.get("/auth/nonce", strict, async (_req, reply) => { const s = await newSession(null); setCookie(reply, s.id); return { nonce: s.nonce }; });
  app.post("/auth/verify", strict, async (req, reply) => {
    const { message, signature } = z.object({ message: z.string().max(3000), signature: z.string().regex(/^0x[0-9a-fA-F]+$/).max(5000) }).parse(req.body);
    const s = await session(req);
    const m = parseSiweMessage(message);
    if (!s || s.address || !m.address || m.nonce !== s.nonce || m.domain !== env.SIWE_DOMAIN || m.chainId !== 99901) throw new UserError("Sign-in expired. Please try again.", 401);
    const ok = await client.verifySiweMessage({ message, signature: signature as `0x${string}`, domain: env.SIWE_DOMAIN, nonce: s.nonce });
    const used = await db.session.deleteMany({ where: { id: s.id } }); // a nonce works once
    if (!ok || !used.count) throw new UserError("Signature check failed", 401);
    const address = m.address.toLowerCase();
    await db.user.upsert({ where: { address }, create: { address }, update: {} });
    if (paper) await paper.faucet(address);
    setCookie(reply, (await newSession(address)).id);
    return { address };
  });
  app.get("/auth/me", async (req) => ({ address: await viewer(req) }));
  app.post("/auth/logout", async (req, reply) => { const s = await session(req); if (s) await db.session.deleteMany({ where: { id: s.id } }); reply.clearCookie(COOKIE, { path: "/" }); return { ok: true }; });

  // ---- status
  app.get("/health", async () => { await db.$queryRaw`SELECT 1`; return { ok: true }; });
  const launchFee = async () => (chain.mode === "live" && env.FACTORY_ADDRESS ? await client.readContract({ address: env.FACTORY_ADDRESS, abi: factoryAbi, functionName: "launchFee" }) : BigInt((await settings()).launchFeeWei));
  app.get("/status", async (): Promise<Status> => {
    const s = await settings();
    const err = await chain.ready();
    const live = chain.mode === "live";
    return {
      mode: env.MODE, liveReady: live && !err, liveError: err, audited: env.AUDITED, chainId: 99901, explorer: env.ELYSIUM_EXPLORER_URL ?? null, companyWallet: env.COMPANY_WALLET_ADDRESS,
      contracts: { factory: env.FACTORY_ADDRESS ?? null, hook: env.HOOK_ADDRESS ?? null, locker: env.LOCKER_ADDRESS ?? null, universalRouter: V4.universalRouter }, token: env.TOKEN_ADDRESS ?? null,
      hypeUsd: hypeUsd(), hypeUsdAt: hypeUsdAt(), paused: s.pause, launchFeeWei: (await launchFee().catch(() => BigInt(s.launchFeeWei))).toString(), creatorBps: s.creatorBps, cashbackBps: s.cashbackBps, curve: s.curve, privateCaps: s.privateWindow,
      indexer: live ? { block: Number(indexerState.block), lagBlocks: Number(indexerState.head - indexerState.block), healthy: !indexerState.error && Date.now() - indexerState.at < 60_000 } : { block: null, lagBlocks: null, healthy: true },
    };
  });
  app.get("/stats", async (): Promise<StatsDto> => {
    const [tokens, sw, recent, sums] = await Promise.all([
      db.token.count({ where: { status: "LIVE", hidden: false } }), db.swap.aggregate({ where: { orphaned: false }, _sum: { hypeGross: true, sniperTax: true } }),
      db.token.findMany({ where: { status: "LIVE", hidden: false }, orderBy: { launchedAt: "desc" }, take: 12 }),
      db.$queryRaw<{ k: string; s: string }[]>`SELECT split_part(account, ':', 3) AS k, (-SUM(amount))::text AS s FROM "LedgerEntry" e JOIN "LedgerTx" t ON t.id = e."txId" WHERE t.kind IN ('swap_fee', 'reorg_reversal') AND account LIKE 'user:%' GROUP BY 1`,
    ]);
    const dtos = await tokenDtos(recent);
    return { mode: env.MODE, tokens, volumeWei: big(sw._sum.hypeGross).toString(), sniperTaxWei: big(sw._sum.sniperTax).toString(), creatorPaidWei: sums.find((x) => x.k === "stream")?.s ?? "0", cashbackWei: sums.find((x) => x.k === "cashback")?.s ?? "0", recent: dtos.map((t) => ({ symbol: t.symbol, address: t.address, launchedAt: t.launchedAt, sniperTaxWei: t.sniperTaxWei })) };
  });

  // ---- launch
  app.post("/upload", strict, async (req) => {
    await user(req);
    const f = await req.file();
    if (!f || !["image/png", "image/jpeg", "image/webp", "image/gif"].includes(f.mimetype)) throw new UserError("Upload a PNG, JPG, WebP or GIF");
    const buf = await f.toBuffer();
    // Re-encoding strips metadata and anything that is not really an image.
    const img = await sharp(buf, { limitInputPixels: 40_000_000 }).rotate().resize(512, 512, { fit: "cover" }).webp({ quality: 86 }).toBuffer().catch(() => { throw new UserError("That file is not a valid image"); });
    const name = `${randomUUID()}.webp`;
    if (env.BLOB_READ_WRITE_TOKEN) return { url: (await put(`tokens/${name}`, img, { access: "public", contentType: "image/webp", token: env.BLOB_READ_WRITE_TOKEN })).url };
    if (env.NODE_ENV === "production" && env.MODE === "live") throw new UserError("Image storage is not configured", 503);
    await writeFile(resolve(uploads, name), img);
    return { url: `/api/uploads/${name}` };
  });
  const launchDto = async (t: Token): Promise<LaunchDto> => ({ id: t.id, launchKey: t.launchKey, status: t.status as LaunchDto["status"], address: t.address, txHash: t.txHash, poolId: t.poolId, positionId: t.positionId, error: t.error, launchFeeWei: (await launchFee()).toString(), symbol: t.symbol, name: t.name, steps: { deployed: t.status === "LIVE", pool: t.status === "LIVE", liquidity: t.status === "LIVE", locked: t.status === "LIVE" } });
  app.post("/launches", strict, async (req) => {
    const creator = await user(req);
    if (await isPaused("launches")) throw new UserError("Launches are paused", 503);
    const err = await chain.ready();
    if (err) throw new UserError(`Launches are unavailable: ${err}`, 503);
    const b = zLaunch.parse(req.body);
    if (!/^(\/api\/uploads\/[\w-]+\.webp|https:\/\/[\w.-]+\.public\.blob\.vercel-storage\.com\/[\w./-]+)$/.test(b.imageUrl)) throw new UserError("Upload the image through the form");
    const t = await atomic(async (tx) => {
      await lock(tx, `symbol:${b.symbol}`);
      const same = await tx.token.findUnique({ where: { creator_idemKey: { creator, idemKey: b.key } } });
      if (same) return same;
      const taken = await tx.token.findFirst({ where: { symbol: b.symbol, OR: [{ status: "LIVE" }, { status: "SUBMITTED" }, { status: "DRAFT", creator: { not: creator }, createdAt: { gte: new Date(Date.now() - 1_800_000) } }] } });
      if (taken) throw new UserError(`$${b.symbol} is already taken`, 409);
      const id = randomUUID();
      return tx.token.create({ data: { id, launchKey: keccak256(toHex(`agorand:${id}`)), idemKey: b.key, creator, name: b.name, symbol: b.symbol, description: b.description, imageUrl: b.imageUrl, x: b.x, telegram: b.telegram, website: b.website, privateMinutes: b.privateMinutes, hypeLiquidity: dec(b.hypeLiquidity), streamDays: b.stream?.days, streamPrice: b.stream ? dec(b.stream.price) : null } });
    });
    return launchDto(t);
  });
  const mine = async (req: FastifyRequest) => { const a = await user(req); const t = await db.token.findUnique({ where: { id: (req.params as { id: string }).id } }); if (!t || t.creator !== a) throw new UserError("Launch not found", 404); return t; };
  app.post("/launches/:id/paper", strict, async (req) => { if (!paper) throw new UserError("Only in paper mode", 403); return launchDto(await paper.launch(await mine(req), await settings())); });
  app.post("/launches/:id/submitted", strict, async (req) => {
    const t = await mine(req);
    const { txHash } = z.object({ txHash: zHash }).parse(req.body);
    await db.token.updateMany({ where: { id: t.id, status: { in: ["DRAFT", "FAILED"] } }, data: { status: "SUBMITTED", txHash, error: null } });
    return launchDto(await db.token.findUniqueOrThrow({ where: { id: t.id } }));
  });
  app.get("/launches/:id", async (req) => {
    const t = await mine(req);
    if (t.status === "SUBMITTED" && t.txHash && chain instanceof LiveChain) {
      const r = await client.getTransactionReceipt({ hash: t.txHash as `0x${string}` }).catch(() => null);
      if (r?.status === "reverted") await db.token.updateMany({ where: { id: t.id, status: "SUBMITTED" }, data: { status: "FAILED", error: "The launch transaction reverted. Nothing was deployed. You can retry." } });
    }
    return launchDto(await db.token.findUniqueOrThrow({ where: { id: t.id } }));
  });

  // ---- tokens
  app.get("/tokens", async (req) => {
    const q = z.object({ sort: z.enum(["trending", "new", "volume", "safe"]).default("trending"), q: z.string().max(60).default(""), minLiq: z.coerce.number().min(0).default(0), locked: z.string().optional() }).parse(req.query);
    const rows = await db.token.findMany({ where: { status: "LIVE", hidden: false, ...(q.q ? { OR: [{ name: { contains: q.q, mode: "insensitive" } }, { symbol: { contains: q.q, mode: "insensitive" } }, { address: q.q.toLowerCase() }] } : {}) }, orderBy: { launchedAt: "desc" }, take: 300 });
    const d = (await tokenDtos(rows)).filter((t) => t.liquidityHype >= q.minLiq);
    const heat = (t: (typeof d)[number]) => (t.volume24h + t.trades24h * 0.1) / ((Date.now() - t.launchedAt) / 3_600_000 + 2) ** 0.8;
    const by = { trending: (a: (typeof d)[number], b: (typeof d)[number]) => heat(b) - heat(a), new: (a: (typeof d)[number], b: (typeof d)[number]) => b.launchedAt - a.launchedAt, volume: (a: (typeof d)[number], b: (typeof d)[number]) => b.volume24h - a.volume24h, safe: (a: (typeof d)[number], b: (typeof d)[number]) => a.sniperShare - b.sniperShare || b.volume24h - a.volume24h };
    return (q.sort === "safe" ? d.filter((t) => t.trades24h > 0) : d).sort(by[q.sort]).slice(0, 100);
  });
  const byAddr = async (req: FastifyRequest) => { const a = zAddress.parse((req.params as { address: string }).address); const t = await db.token.findUnique({ where: { address: a } }); if (!t || t.status !== "LIVE" || t.hidden) throw new UserError("Token not found", 404); return t; };
  app.get("/tokens/:address", async (req): Promise<TokenDetail> => {
    const t = await byAddr(req);
    const [d] = await tokenDtos([t]);
    const c = t.curve as unknown as Curve, ts = Math.floor(Date.now() / 1000);
    if (!d) throw new UserError("Token not found", 404);
    return { ...d, curve: c, fee: { buy: currentFee(c, feeState(t), true, ts), sell: currentFee(c, feeState(t), false, ts) }, locker: env.LOCKER_ADDRESS ?? null, refStale: t.refAt === 0 || ts > t.refAt + c.refMaxAge, refPriceHype: t.refTick === null ? null : 1 / 1.0001 ** t.refTick };
  });
  app.get("/tokens/:address/candles", async (req): Promise<Candle[]> => {
    const t = await byAddr(req);
    const { tf } = z.object({ tf: z.coerce.number().refine((n) => [60, 300, 3600, 86400].includes(n)).default(60) }).parse(req.query);
    const rows = await db.$queryRaw<{ t: number; o: number; h: number; l: number; c: number; v: number }[]>`
      SELECT (floor(extract(epoch FROM ts) / ${tf}::int) * ${tf}::int)::float8 AS t, (array_agg("priceHype" ORDER BY ts, "blockNumber", "logIndex"))[1] AS o, MAX("priceHype") AS h, MIN("priceHype") AS l,
        (array_agg("priceHype" ORDER BY ts DESC, "blockNumber" DESC, "logIndex" DESC))[1] AS c, (SUM("hypeGross") / 1e18)::float8 AS v
      FROM "Swap" WHERE "tokenId" = ${t.id} AND NOT orphaned GROUP BY 1 ORDER BY 1 DESC LIMIT 500`;
    const asc = rows.reverse();
    return asc.map((r, i) => { const o = asc[i - 1]?.c ?? Number(t.hypeLiquidity) / 1e27; return { ...r, o, h: Math.max(r.h, o), l: Math.min(r.l, o) }; });
  });
  app.get("/tokens/:address/trades", async (req) => { const t = await byAddr(req); return (await db.swap.findMany({ where: { tokenId: t.id, orphaned: false }, orderBy: { ts: "desc" }, take: 60 })).map((s) => tradeDto(s, t)); });
  app.get("/tokens/:address/holders", async (req) => {
    const t = await byAddr(req);
    return (await holderRows([t.id])).slice(0, 60).map((h) => ({ address: h.address, amountWei: h.amount, pct: Number(h.amount) / 1e25, label: poolAddresses.has(h.address) ? "Liquidity pool" : h.address === env.COMPANY_WALLET_ADDRESS ? "Agorand (index and private buyers)" : h.address === t.creator ? "Creator" : null }));
  });
  app.get("/tokens/:address/quote", async (req): Promise<QuoteDto> => {
    const t = await byAddr(req);
    const { side, amount } = z.object({ side: z.enum(["buy", "sell"]), amount: zWei }).parse(req.query);
    const q = await chain.quote(t, side === "buy", amount);
    return { outWei: q.out.toString(), hookFeePips: q.fee.hookFee, lpFeePips: q.fee.lpFee, launchFeePips: q.fee.launchFee, impactBps: q.impactBps, hookFeeWei: q.hookFee?.toString() ?? null };
  });
  app.post("/paper/trade", strict, async (req) => {
    if (!paper) throw new UserError("Only in paper mode", 403);
    const a = await user(req);
    const b = zSwap.parse(req.body);
    if (await isPaused("all")) throw new UserError("Trading is paused", 503);
    const t = await db.token.findUnique({ where: { address: b.token } });
    if (!t) throw new UserError("Token not found", 404);
    const f = await paper.swap({ key: `${a}:${b.key}`, tokenId: t.id, trader: a, isBuy: b.side === "buy", amountIn: b.amountIn, minOut: b.minOut });
    return { txHash: f.txHash };
  });

  // ---- wallet
  app.get("/wallet", async (req): Promise<WalletDto> => {
    const a = await user(req);
    const [bal, cb, st, sh, hype, tier] = await Promise.all([owed(db, A.balance(a)), owed(db, A.cashback(a)), owed(db, A.stream(a)), owed(db, A.shares(a), INDEX_SHARE), chain.balance(HYPE, a).catch(() => null), tierOf(chain, a).catch(() => null)]);
    return { address: a, isAdmin: env.ADMIN_WALLETS.includes(a), hypeWei: hype?.toString() ?? null, balanceWei: bal.toString(), cashbackWei: cb.toString(), streamWei: st.toString(), sharesWei: sh.toString(), tier: tier?.name ?? "Unknown", tierShareBps: tier?.shareBps ?? 0, agorandWei: tier?.balance.toString() ?? null };
  });
  app.get("/wallet/token/:address", async (req) => { const a = await user(req); const t = await byAddr(req); return { amountWei: (await chain.balance(t.address ?? "", a)).toString() }; });
  app.post("/deposits", strict, async (req) => {
    const a = await user(req);
    if (paper) {
      const b = zAmount.parse(req.body);
      await paper.paperDeposit(a, b.key, b.amount, (tx, txHash, block) => creditDeposit(tx, { address: a, txHash, amount: b.amount, block }));
      return { ok: true };
    }
    const { txHash } = z.object({ txHash: zHash }).parse(req.body);
    const d = await chain.deposit(a, txHash);
    await atomic((tx) => creditDeposit(tx, { address: a, txHash, ...d }));
    return { ok: true };
  });
  app.post("/withdraw", strict, async (req) => { const a = await user(req); const b = zWithdraw.parse(req.body); return payoutDto(await withdraw(a, b.key, b.amount, "withdraw")); });
  app.post("/cashback/claim", strict, async (req) => {
    const a = await user(req);
    const { key } = z.object({ key: zKey }).parse(req.body);
    const old = await db.payout.findUnique({ where: { key: `cashback:${a}:${key}` } });
    return payoutDto(old ?? (await withdraw(a, key, await owed(db, A.cashback(a)), "cashback")));
  });

  // ---- fee streams
  app.get("/streams", () => streamDtos({ status: { in: ["OPEN", "SOLD"] }, token: { hidden: false } }));
  app.post("/streams", strict, async (req) => { const a = await user(req); if (await isPaused("streams")) throw new UserError("Fee streams are paused", 503); return { id: (await listStream(a, zListStream.parse(req.body))).id }; });
  const sid = (req: FastifyRequest) => (req.params as { id: string }).id;
  app.post("/streams/:id/buy", strict, async (req) => { const a = await user(req); if (await isPaused("streams")) throw new UserError("Fee streams are paused", 503); await buyStream(a, sid(req), z.object({ key: zKey }).parse(req.body).key); return { ok: true }; });
  app.post("/streams/:id/bid", strict, async (req) => { const a = await user(req); if (await isPaused("streams")) throw new UserError("Fee streams are paused", 503); const b = zAmount.parse(req.body); await bidStream(a, sid(req), b.key, b.amount); return { ok: true }; });
  app.post("/streams/:id/cancel", strict, async (req) => { await cancelStream(await user(req), sid(req)); return { ok: true }; });

  // ---- index and private
  app.get("/index", async (req) => indexDto(await viewer(req)));
  app.post("/index/deposit", strict, async (req) => { const b = zAmount.parse(req.body); return { id: (await requestDeposit(await user(req), b.key, b.amount)).id }; });
  app.post("/index/withdraw", strict, async (req) => { const b = zAmount.parse(req.body); return { id: (await requestWithdraw(await user(req), b.key, b.amount)).id }; });
  app.get("/private", async (req) => privateDtos(await viewer(req)));
  app.post("/private/:id/commit", strict, async (req) => { const b = zAmount.parse(req.body); await commitPrivate(await user(req), sid(req), b.key, b.amount); return { ok: true }; });
  app.post("/private/:id/claim", strict, async (req) => payoutDto(await claimPrivate(await user(req), sid(req), zClaimPrivate.parse(req.body).to)));

  // ---- people
  app.get("/leaderboard", async (): Promise<LeaderDto[]> => {
    const rows = await db.swap.groupBy({ by: ["trader"], where: { orphaned: false, trader: { not: env.COMPANY_WALLET_ADDRESS }, ts: { gte: new Date(Date.now() - 30 * 86_400_000) } }, _sum: { hypeGross: true }, _count: true, orderBy: { _sum: { hypeGross: "desc" } }, take: 50 });
    return Promise.all(rows.map(async (r) => ({ address: r.trader, volumeHype: Number(r._sum.hypeGross ?? 0) / 1e18, trades: r._count, cashbackWei: (await cashbackEarned(r.trader)).toString() })));
  });
  const cashbackEarned = async (a: string) => -big((await db.ledgerEntry.aggregate({ _sum: { amount: true }, where: { account: A.cashback(a), tx: { kind: { in: ["swap_fee", "reorg_reversal"] } } } }))._sum.amount);
  app.get("/profile/:address", async (req): Promise<ProfileDto> => {
    const a = zAddress.parse((req.params as { address: string }).address);
    const self = (await viewer(req)) === a;
    const [created, held, vol, owned, sold, shares, payouts] = await Promise.all([
      db.token.findMany({ where: { creator: a, status: "LIVE", hidden: false }, orderBy: { launchedAt: "desc" } }),
      db.$queryRaw<{ tokenId: string; amount: string }[]>`SELECT "tokenId", SUM(CASE WHEN "to" = ${a} THEN amount ELSE 0 END - CASE WHEN "from" = ${a} THEN amount ELSE 0 END)::text AS amount FROM "Transfer" WHERE ("to" = ${a} OR "from" = ${a}) AND NOT orphaned GROUP BY 1 HAVING SUM(CASE WHEN "to" = ${a} THEN amount ELSE 0 END - CASE WHEN "from" = ${a} THEN amount ELSE 0 END) > 0`,
      db.swap.aggregate({ where: { trader: a, orphaned: false }, _sum: { hypeGross: true }, _count: true }), streamDtos({ buyer: a }), streamDtos({ seller: a }), owed(db, A.shares(a), INDEX_SHARE),
      // Payouts include private claims to fresh wallets, so only the owner may see them.
      self ? db.payout.findMany({ where: { address: a }, orderBy: { createdAt: "desc" }, take: 50 }) : [],
    ]);
    const tokens = await tokenDtos(await db.token.findMany({ where: { id: { in: held.map((h) => h.tokenId) }, hidden: false } }));
    return { address: a, created: await tokenDtos(created), holdings: tokens.map((t) => { const amountWei = held.find((h) => h.tokenId === t.id)?.amount ?? "0"; return { token: t, amountWei, valueHype: (Number(amountWei) / 1e18) * t.priceHype }; }), cashbackEarnedWei: (await cashbackEarned(a)).toString(), streamsOwned: owned, streamsSold: sold, sharesWei: shares.toString(), trades: vol._count, volumeHype: Number(vol._sum.hypeGross ?? 0) / 1e18, payouts: payouts.map(payoutDto) };
  });

  // ---- admin
  app.get("/admin", async (req): Promise<AdminDto> => {
    await admin(req);
    const [recon, payouts, alerts, queued, inflight, last, accounts] = await Promise.all([
      db.recon.findMany({ orderBy: { id: "desc" }, take: 30 }), db.payout.findMany({ orderBy: { createdAt: "desc" }, take: 50 }), db.alert.findMany({ orderBy: { ts: "desc" }, take: 30 }), db.outboundTx.count({ where: { status: "QUEUED" } }), db.outboundTx.findMany({ where: { status: "SIGNED" } }),
      db.outboundTx.findFirst({ where: { status: "CONFIRMED" }, orderBy: { updatedAt: "desc" } }),
      db.$queryRaw<{ account: string; asset: string; b: string }[]>`SELECT CASE WHEN account LIKE 'user:%' THEN 'users:' || split_part(account, ':', 3) WHEN account LIKE 'private:%' THEN 'private rounds' WHEN account LIKE 'bid:%' THEN 'auction bids' ELSE account END AS account, asset, SUM(amount)::text AS b FROM "LedgerEntry" WHERE asset = 'HYPE' GROUP BY 1, 2 ORDER BY 1`,
    ]);
    return { recon: recon.map((r) => ({ asset: r.asset, onchainWei: r.onchain.toFixed(0), ledgerWei: r.ledger.toFixed(0), driftWei: r.onchain.minus(r.ledger).toFixed(0), ok: r.ok, ts: r.ts.getTime(), block: r.block === null ? null : Number(r.block) })), payouts: payouts.map(payoutDto), alerts: alerts.map((a) => ({ id: a.id, level: a.level, message: a.message, ts: a.ts.getTime() })), sender: { queued, inflight: inflight.length, lastConfirmed: last?.updatedAt.getTime() ?? null, stuck: inflight.some((i) => Date.now() - (i.signedAt?.getTime() ?? 0) > 300_000) }, accounts: accounts.map((x) => ({ account: x.account, asset: x.asset, balanceWei: x.b })) };
  });
  app.get("/admin/settings", async (req) => { await admin(req); return settings(); });
  app.put("/admin/settings", async (req) => { await admin(req); const s = zSettings.parse(req.body); await saveSettings(s); return s; });
  app.post("/admin/reconcile", async (req) => { await admin(req); return { ok: await reconcile(chain, env) }; });
  app.post("/admin/rebalance", async (req) => { await admin(req); await requestRebalance(new Date().toISOString().slice(0, 16)); return { ok: true }; });
  app.post("/admin/tokens/:address", async (req) => { await admin(req); const b = z.object({ hidden: z.boolean().optional(), flagged: z.boolean().optional(), hlMarket: z.string().max(20).nullable().optional() }).parse(req.body); await db.token.update({ where: { address: zAddress.parse((req.params as { address: string }).address) }, data: b }); return { ok: true }; });
  app.get("/admin/users/:address", async (req) => {
    await admin(req);
    const a = zAddress.parse((req.params as { address: string }).address);
    const rows = await db.$queryRaw<{ account: string; asset: string; b: string }[]>`SELECT account, asset, (-SUM(amount))::text AS b FROM "LedgerEntry" WHERE account LIKE ${`user:${a}:%`} GROUP BY 1, 2`;
    return { address: getAddress(a), accounts: rows.map((r) => ({ account: r.account, asset: r.asset, balanceWei: r.b })), payouts: (await db.payout.findMany({ where: { address: a }, orderBy: { createdAt: "desc" }, take: 30 })).map(payoutDto), commits: (await db.privateCommit.findMany({ where: { address: a } })).map((c) => ({ tokenId: c.tokenId, amountWei: c.amount.toFixed(0), status: c.status })) };
  });

  app.get("/ws", { websocket: true }, (socket) => {
    const off = subscribe((m) => { if (socket.readyState === 1 && socket.bufferedAmount < 1_000_000) socket.send(m); });
    const ping = setInterval(() => socket.ping(), 30_000);
    const end = () => { off(); clearInterval(ping); };
    socket.on("close", end);
    socket.on("error", end);
  });
  return app;
}
