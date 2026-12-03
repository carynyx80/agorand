import { z } from "zod";
export const zAddress = z.string().regex(/^0x[0-9a-fA-F]{40}$/, "Invalid address").transform((s) => s.toLowerCase() as `0x${string}`);
export const zHash = z.string().regex(/^0x[0-9a-fA-F]{64}$/, "Invalid transaction hash").transform((s) => s.toLowerCase() as `0x${string}`);
export const zWei = z.string().regex(/^[1-9]\d{0,40}$/, "Enter an amount above zero").transform((s) => BigInt(s));
export const zKey = z.string().uuid();
const link = (hosts: string[] | null) =>
  z.string().trim().max(200).optional().transform((s) => s || undefined).refine((s) => {
    if (!s) return true;
    try { const u = new URL(s); return u.protocol === "https:" && (!hosts || hosts.includes(u.hostname.replace(/^www\./, ""))); } catch { return false; }
  }, hosts ? `Must be an https link on ${hosts.join(" or ")}` : "Must be an https link");

const BLOCKED = ["fuck", "shit", "cunt", "nigger", "nigga", "faggot", "retard", "rape", "kike", "spic", "hitler", "nazi", "porn"];
export function hasProfanity(s: string): boolean {
  const n = s.toLowerCase().replace(/[0@]/g, "o").replace(/[1!|]/g, "i").replace(/3/g, "e").replace(/\$|5/g, "s").replace(/4/g, "a");
  const words = n.split(/[^a-z]+/);
  return BLOCKED.some((w) => words.includes(w) || words.includes(`${w}s`) || (w.length > 4 && n.replace(/[^a-z]/g, "").includes(w)));
}
const clean = (m: string) => [(s: string) => !hasProfanity(s), { message: m }] as const;

export const zLaunch = z.object({
  key: zKey,
  name: z.string().trim().min(2, "At least 2 characters").max(32, "At most 32 characters").refine(...clean("Please pick another name")),
  symbol: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{2,10}$/, "2 to 10 letters or numbers").refine(...clean("Please pick another ticker")),
  description: z.string().trim().max(500, "At most 500 characters").refine(...clean("Please reword the description")),
  imageUrl: z.string().max(400).min(1, "Upload an image"),
  x: link(["x.com", "twitter.com"]),
  telegram: link(["t.me", "telegram.me"]),
  website: link(null),
  hypeLiquidity: zWei.refine((v) => v >= 10n ** 16n, "Minimum liquidity is 0.01 HYPE").refine((v) => v <= 100_000n * 10n ** 18n, "Too much liquidity"),
  privateMinutes: z.number().int().min(0).max(60),
  stream: z.object({ days: z.union([z.literal(7), z.literal(30), z.literal(90)]), price: zWei }).optional(),
});
export const zSwap = z.object({ key: zKey, token: zAddress, side: z.enum(["buy", "sell"]), amountIn: zWei, minOut: z.string().regex(/^\d{1,41}$/).transform((s) => BigInt(s)) });
export const zListStream = z.object({ key: zKey, token: zAddress, days: z.union([z.literal(7), z.literal(30), z.literal(90)]), kind: z.enum(["FIXED", "AUCTION"]), price: zWei, auctionHours: z.number().int().min(1).max(168).default(24) });
export const zAmount = z.object({ key: zKey, amount: zWei });
export const zWithdraw = z.object({ key: zKey, amount: zWei });
export const zClaimPrivate = z.object({ key: zKey, to: zAddress });
const pips = (max: number) => z.number().int().min(0).max(max);
export const zCurve = z.object({
  steps: z.array(pips(500_000)).length(10), stepSeconds: z.number().int().min(0).max(360), baseFee: pips(50_000), volWindow: z.number().int().min(1).max(86_400),
  volPipsPerTick: pips(1000), volMaxFee: pips(500_000), driftShareBps: z.number().int().min(0).max(10_000), driftMaxFee: pips(100_000), refMaxAge: z.number().int().min(10).max(3600),
}).refine((c) => c.steps.every((s, i) => s >= c.baseFee && (i === 0 || s <= (c.steps[i - 1] ?? 0))), "Steps must fall toward the base fee");
export const zSettings = z.object({
  curve: zCurve,
  creatorBps: z.number().int().min(0).max(9000), cashbackBps: z.number().int().min(0).max(9000),
  launchFeeWei: z.string().regex(/^\d+$/),
  index: z.object({ size: z.number().int().min(1).max(10), minLiquidityHype: z.number().min(0), minAgeHours: z.number().min(0), minHolders: z.number().int().min(0), maxTopHolderBps: z.number().int().min(100).max(10_000), maxSlippageBps: z.number().int().min(10).max(5000) }),
  privateWindow: z.object({ maxPerWalletHype: z.number().positive(), maxTotalHype: z.number().positive() }),
  userDailyPayoutHype: z.number().positive(),
  pause: z.object({ all: z.boolean(), launches: z.boolean(), payouts: z.boolean(), index: z.boolean(), private: z.boolean(), streams: z.boolean() }),
}).refine((s) => s.creatorBps + s.cashbackBps < 10_000, "Creator and cashback shares must stay below 100%");
export type Settings = z.infer<typeof zSettings>;
export type LaunchInput = z.input<typeof zLaunch>;
