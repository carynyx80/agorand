import { DEFAULT_CURVE, type Settings, zSettings } from "@agorand/shared";
import { parseEther } from "viem";
import { db, json } from "./db";
import type { Env } from "./env";
let env: Env;
export async function initSettings(e: Env) {
  env = e;
  // A database belongs to one mode forever, so paper numbers can never mix with real money.
  const m = await db.setting.upsert({ where: { key: "mode" }, create: { key: "mode", value: e.MODE }, update: {} });
  if (m.value !== e.MODE) throw new Error(`This database was created in ${String(m.value)} mode. Use a separate database for ${e.MODE} mode.`);
}
export const defaults = (): Settings => ({
  curve: DEFAULT_CURVE, creatorBps: env.CREATOR_FEE_BPS, cashbackBps: env.CASHBACK_BPS, launchFeeWei: parseEther(env.LAUNCH_FEE_HYPE).toString(),
  index: { size: 10, minLiquidityHype: 5, minAgeHours: 24, minHolders: 10, maxTopHolderBps: 3000, maxSlippageBps: 500 },
  privateWindow: { maxPerWalletHype: 5, maxTotalHype: 100 }, userDailyPayoutHype: 500,
  pause: { all: false, launches: false, payouts: false, index: false, private: false, streams: false },
});
export async function settings(): Promise<Settings> {
  const r = await db.setting.findUnique({ where: { key: "settings" } });
  const p = zSettings.safeParse(r?.value);
  return p.success ? p.data : defaults();
}
export const saveSettings = (s: Settings) => db.setting.upsert({ where: { key: "settings" }, create: { key: "settings", value: json(s) }, update: { value: json(s) } });
export async function isPaused(k: keyof Settings["pause"]) {
  const { pause } = await settings();
  return pause.all || pause[k];
}
export async function alert(level: "info" | "warn" | "critical", message: string) {
  await db.alert.create({ data: { level, message } });
  console.error(`[${level}] ${message}`);
  if (env.ALERT_WEBHOOK_URL) await fetch(env.ALERT_WEBHOOK_URL, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: `AGORAND ${level}: ${message}`, content: `AGORAND ${level}: ${message}` }) }).catch(() => undefined);
}
