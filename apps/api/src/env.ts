import { COMPANY_WALLET, ELYSIUM_RPC, V4 } from "@agorand/shared";
import { z } from "zod";
const addr = z.string().regex(/^0x[0-9a-fA-F]{40}$/).transform((s) => s.toLowerCase() as `0x${string}`);
const blank = <T extends z.ZodTypeAny>(t: T) => z.preprocess((v) => (v === "" ? undefined : v), t);
const bool = blank(z.enum(["true", "false"]).default("false")).transform((v) => v === "true");
const schema = z.object({
  MODE: blank(z.enum(["paper", "live"]).default("paper")),
  NODE_ENV: blank(z.string().default("development")),
  PORT: blank(z.coerce.number().default(4000)),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: blank(z.string().optional()),
  ELYSIUM_RPC_URL: blank(z.string().url().default(ELYSIUM_RPC)),
  ELYSIUM_EXPLORER_URL: blank(z.string().url().optional()),
  COMPANY_WALLET_ADDRESS: blank(addr.default(COMPANY_WALLET)),
  COMPANY_WALLET_PRIVATE_KEY: blank(z.string().regex(/^(0x)?[0-9a-fA-F]{64}$/).optional()),
  ADMIN_WALLETS: blank(z.string().default("")).transform((s) => s.split(",").map((a) => a.trim().toLowerCase()).filter(Boolean)),
  TOKEN_ADDRESS: blank(addr.optional()),
  V4_POOL_MANAGER: blank(addr.default(V4.poolManager)),
  V4_POSITION_MANAGER: blank(addr.default(V4.positionManager)),
  WHYPE_ADDRESS: blank(addr.default(V4.whype)),
  FACTORY_ADDRESS: blank(addr.optional()),
  HOOK_ADDRESS: blank(addr.optional()),
  LOCKER_ADDRESS: blank(addr.optional()),
  START_BLOCK: blank(z.coerce.bigint().optional()),
  CONFIRMATIONS: blank(z.coerce.number().int().min(2).default(20)),
  CREATOR_FEE_BPS: blank(z.coerce.number().int().default(4000)),
  CASHBACK_BPS: blank(z.coerce.number().int().default(2000)),
  PLATFORM_FEE_BPS: blank(z.coerce.number().int().default(4000)),
  LAUNCH_FEE_HYPE: blank(z.string().regex(/^\d+(\.\d+)?$/).default("0.1")),
  ORACLE_ENABLED: bool,
  AUDITED: bool,
  BLOB_READ_WRITE_TOKEN: blank(z.string().optional()),
  SIWE_DOMAIN: blank(z.string().default("localhost:3000")),
  SESSION_SECRET: blank(z.string().min(32).optional()),
  ALERT_WEBHOOK_URL: blank(z.string().url().optional()),
});
export type Env = Omit<z.infer<typeof schema>, "SESSION_SECRET"> & { SESSION_SECRET: string };
export function loadEnv(src: NodeJS.ProcessEnv = process.env): Env {
  const r = schema.safeParse(src);
  // Only field names are printed: values may be secret.
  if (!r.success) throw new Error(`Bad environment: ${r.error.issues.map((i) => i.path.join(".")).join(", ")}`);
  const e = r.data;
  if (e.CREATOR_FEE_BPS + e.CASHBACK_BPS + e.PLATFORM_FEE_BPS !== 10_000) throw new Error("CREATOR_FEE_BPS + CASHBACK_BPS + PLATFORM_FEE_BPS must equal 10000");
  if (e.NODE_ENV === "production" && !e.SESSION_SECRET) throw new Error("SESSION_SECRET (32+ chars) is required in production");
  if (e.MODE === "live") {
    const missing = (["COMPANY_WALLET_PRIVATE_KEY", "FACTORY_ADDRESS", "HOOK_ADDRESS", "LOCKER_ADDRESS", "START_BLOCK", "REDIS_URL"] as const).filter((k) => e[k] === undefined);
    if (missing.length) throw new Error(`Live mode needs: ${missing.join(", ")}`);
  }
  return { ...e, SESSION_SECRET: e.SESSION_SECRET ?? "dev-only-secret-dev-only-secret-dev" };
}
