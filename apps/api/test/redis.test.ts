import { Redis } from "ioredis";
import { beforeAll, describe, expect, it } from "vitest";
import { startJobs } from "../src/jobs";
import { db } from "../src/db";
import { chain, env, reset } from "./helpers";
// Runs where a Redis is available (CI sets REDIS_URL). Skipped elsewhere.
describe.skipIf(!process.env.REDIS_URL)("BullMQ scheduler", () => {
  beforeAll(reset);
  it("runs the repeating jobs through Redis and shuts down cleanly", async () => {
    const redis = new Redis(process.env.REDIS_URL ?? "");
    const stop = startJobs(env, chain);
    try {
      await expect.poll(() => db.recon.count(), { timeout: 20_000 }).toBeGreaterThan(0); // the reconcile job ran
      await expect.poll(() => redis.zcard("bull:agorand:completed"), { timeout: 20_000 }).toBeGreaterThan(3);
      expect(await redis.zcard("bull:agorand:failed")).toBe(0);
      expect(await redis.zcard("bull:agorand:repeat")).toBe(10);
    } finally { await stop(); redis.disconnect(); }
  });
});
