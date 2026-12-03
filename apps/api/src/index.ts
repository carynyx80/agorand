import { buildApp } from "./app";
import { db } from "./db";
import { loadEnv } from "./env";
import { startJobs } from "./jobs";
import { LiveChain, verifyContracts } from "./live";
import { PaperChain } from "./paper";
import { initSettings } from "./settings";
import { pollPrices } from "./prices";

const env = loadEnv();
delete process.env.COMPANY_WALLET_PRIVATE_KEY;
await initSettings(env);
if (env.MODE === "live") {
  const err = await verifyContracts(env);
  if (err) { console.error(`Refusing to start in live mode: ${err}`); process.exit(1); }
}
const chain = env.MODE === "live" ? new LiveChain(env) : new PaperChain(env);
await pollPrices().catch((e: unknown) => console.error("[prices]", e instanceof Error ? e.message : "error"));
const app = await buildApp(env, chain);
const stop = startJobs(env, chain);
await app.listen({ port: env.PORT, host: "::" });
console.log(`AGORAND API on :${env.PORT} (${env.MODE} mode)`);
for (const s of ["SIGINT", "SIGTERM"] as const) process.once(s, () => { void (async () => { await stop(); await app.close(); await db.$disconnect(); process.exit(0); })(); });
