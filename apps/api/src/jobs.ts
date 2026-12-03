import { priceToTick } from "@agorand/shared";
import { Queue, Worker } from "bullmq";
import { Redis } from "ioredis";
import type { Chain } from "./chain";
import { db } from "./db";
import type { Env } from "./env";
import { indexOnce, indexerState } from "./indexer";
import { indexTick, requestRebalance, snapshotNav } from "./indexfund";
import { LiveChain } from "./live";
import { dispatchPayouts, reconcile } from "./money";
import { hypeUsd, midUsd, pollPrices } from "./prices";
import { privateTick } from "./private";
import { isPaused } from "./settings";
import { payStreams, settleAuctions } from "./streams";
import { publish } from "./bus";

/**
 * Reference price per token. If an admin maps the token to a Hyperliquid market, that price is used. Otherwise the token's
 * USD price is anchored (30 min EMA) and converted with the live HYPE price, so a HYPE move on Hyperliquid shows up as pool drift.
 */
export async function updateReferences(chain: Chain) {
  const usd = hypeUsd();
  if (usd === null) return; // feed down: the hook ignores the reference once it is stale
  const tokens = await db.token.findMany({ where: { status: "LIVE", swaps: { some: { ts: { gte: new Date(Date.now() - 3_600_000) } } } }, take: 100 });
  const out: { token: (typeof tokens)[number]; tick: number }[] = [];
  for (const t of tokens) {
    if (t.priceHype <= 0) continue;
    const mapped = t.hlMarket ? midUsd(t.hlMarket) : null;
    const poolUsd = t.priceHype * usd;
    const anchor = t.anchorUsd === null ? poolUsd : t.anchorUsd + (poolUsd - t.anchorUsd) * (1 - 0.5 ** (1 / 30));
    await db.token.update({ where: { id: t.id }, data: { anchorUsd: anchor } });
    const tick = priceToTick((mapped ?? anchor) / usd);
    const stale = Date.now() / 1000 - t.refAt > 240;
    if (t.refTick === null || Math.abs(tick - t.refTick) > 50 || stale) out.push({ token: t, tick });
  }
  if (out.length) await chain.setReference(out);
}
type Job = { every: number; run: () => Promise<unknown> };
export function startJobs(env: Env, chain: Chain): () => Promise<void> {
  const jobs: Record<string, Job> = {
    prices: { every: 10_000, run: async () => { await pollPrices(); publish({ type: "status", hypeUsd: hypeUsd() }); } },
    references: { every: 60_000, run: () => updateReferences(chain) },
    auctions: { every: 15_000, run: settleAuctions },
    private: { every: 2_000, run: () => privateTick(chain) },
    payouts: { every: 2_000, run: () => dispatchPayouts(chain) },
    streams: { every: 600_000, run: async () => { if (!(await isPaused("payouts"))) await payStreams(); } },
    index: { every: 3_000, run: () => indexTick(chain) },
    nav: { every: 600_000, run: snapshotNav },
    rebalance: { every: 3_600_000, run: () => requestRebalance() },
    reconcile: { every: 300_000, run: () => reconcile(chain, env) },
  };
  let stopped = false;
  const errs = new Map<string, string>();
  const safe = async (name: string, f: () => Promise<unknown>) => {
    try { const r = await f(); errs.delete(name); return r; } catch (e) {
      const m = e instanceof Error ? (e.message.split("\n")[0] ?? "") : "error";
      if (errs.get(name) !== m) console.error(`[job ${name}] ${m}`);
      errs.set(name, m);
      return undefined;
    }
  };
  const loop = async (name: string, idle: number, f: () => Promise<boolean>) => { while (!stopped) { const more = await safe(name, f); if (!more) await new Promise((r) => setTimeout(r, idle)); } };
  void loop("sender", 1000, () => chain.senderTick());
  if (chain instanceof LiveChain) void loop("indexer", 1000, async () => { try { const r = await indexOnce(env, chain); indexerState.error = null; return r; } catch (e) { indexerState.error = "Indexer cannot reach the RPC"; throw e; } });

  const running = new Set<string>();
  const once = async (name: string) => {
    const j = jobs[name];
    if (!j || running.has(name)) return;
    running.add(name);
    try { await safe(name, j.run); } finally { running.delete(name); }
  };
  if (env.REDIS_URL) {
    const connection = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
    const queue = new Queue("agorand", { connection, defaultJobOptions: { removeOnComplete: 100, removeOnFail: 100 } });
    const worker = new Worker("agorand", (j) => once(j.name), { connection, concurrency: 12 });
    worker.on("error", (e) => console.error("[bullmq]", e.message));
    for (const [name, j] of Object.entries(jobs)) void safe(name, () => queue.upsertJobScheduler(name, { every: j.every }, { name }));
    return async () => { stopped = true; await worker.close(); await queue.close(); connection.disconnect(); };
  }
  const timers = Object.entries(jobs).map(([name, j]) => { void once(name); return setInterval(() => void once(name), j.every); });
  return async () => { stopped = true; timers.forEach(clearInterval); };
}
