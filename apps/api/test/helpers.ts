import { randomUUID } from "node:crypto";
import { HYPE, SUPPLY } from "@agorand/shared";
import { keccak256, parseEther, toHex } from "viem";
import { atomic, db, dec } from "../src/db";
import { loadEnv } from "../src/env";
import { creditDeposit, reconcile } from "../src/money";
import { PaperChain } from "../src/paper";
import { initSettings, saveSettings, defaults, settings } from "../src/settings";
import { dispatchPayouts } from "../src/money";
import { poolAddresses } from "../src/ingest";

export const env = loadEnv({ ...process.env, MODE: "paper" }); // Vite sets its own MODE
export const chain = new PaperChain(env);
export const E = (n: number | string) => parseEther(String(n));
export const wallet = () => keccak256(toHex(randomUUID())).slice(0, 42);
export const uid = () => randomUUID();
export async function reset() {
  await db.$executeRawUnsafe(`TRUNCATE "Setting","Session","User","Token","Swap","Transfer","LedgerTx","LedgerEntry","Deposit","Payout","OutboundTx","StreamListing","IndexOp","IndexTarget","IndexNav","PrivateRound","PrivateCommit","Checkpoint","Recon","Alert","PaperBalance" CASCADE`);
  await initSettings(env);
  await saveSettings(defaults());
  poolAddresses.add(env.V4_POOL_MANAGER);
}
export async function user(deposit = 0) {
  const a = wallet();
  await chain.faucet(a);
  if (deposit) { const k = uid(); await chain.paperDeposit(a, k, E(deposit), (tx, txHash, block) => creditDeposit(tx, { address: a, txHash, amount: E(deposit), block })); }
  return a;
}
let n = 0;
export async function launch(o: { creator?: string; hype?: number; privateMinutes?: number; stream?: { days: number; price: bigint }; ageHours?: number } = {}) {
  const creator = o.creator ?? (await user());
  const id = uid();
  const t = await db.token.create({ data: { id, launchKey: keccak256(toHex(id)), idemKey: uid(), creator, name: `Coin ${++n}`, symbol: `C${n}`, hypeLiquidity: dec(E(o.hype ?? 50)), privateMinutes: o.privateMinutes ?? 0, streamDays: o.stream?.days, streamPrice: o.stream ? dec(o.stream.price) : null } });
  const live = await chain.launch(t, await settings());
  if (o.ageHours) return db.token.update({ where: { id }, data: { launchedAt: new Date(Date.now() - o.ageHours * 3.6e6), openAt: new Date(Date.now() - o.ageHours * 3.6e6) } });
  return live;
}
export const buy = (trader: string, tokenId: string, hype: number) => chain.swap({ key: uid(), tokenId, trader, isBuy: true, amountIn: E(hype), minOut: 0n });
export async function drain() { await dispatchPayouts(chain); while (await chain.senderTick()); }
/** Every asset sums to zero, the simulated wallet equals the ledger, and no user account is negative. */
export async function invariants() {
  const sums = await db.$queryRaw<{ asset: string; s: string }[]>`SELECT asset, SUM(amount)::text s FROM "LedgerEntry" GROUP BY 1 HAVING SUM(amount) <> 0`;
  if (sums.length) throw new Error(`unbalanced ${JSON.stringify(sums)}`);
  const neg = await db.$queryRaw<{ account: string }[]>`SELECT account, asset FROM "LedgerEntry" WHERE account NOT IN ('asset:wallet', 'index:shares') GROUP BY 1, 2 HAVING -SUM(amount) < 0`;
  if (neg.length) throw new Error(`negative ${JSON.stringify(neg)}`);
  if (!(await reconcile(chain, env))) throw new Error("wallet below ledger");
  const last = await db.recon.findFirstOrThrow({ where: { asset: HYPE }, orderBy: { id: "desc" } });
  if (!last.onchain.equals(last.ledger)) throw new Error(`drift ${last.onchain} vs ${last.ledger}`);
}
export { atomic, db, SUPPLY };
