import { Prisma, PrismaClient } from "@prisma/client";
export const db = new PrismaClient();
export type Tx = Prisma.TransactionClient;
export const dec = (v: bigint) => new Prisma.Decimal(v.toString());
export const big = (v: Prisma.Decimal | null | undefined) => (v ? BigInt(v.toFixed(0)) : 0n);
export const json = (v: unknown) => JSON.parse(JSON.stringify(v, (_, x: unknown) => (typeof x === "bigint" ? x.toString() : x))) as Prisma.InputJsonValue;
/** Transaction-scoped advisory lock. Every balance check and spend runs under the account's lock. */
export const lock = (tx: Tx, name: string) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${name}, 0))`;
export const atomic = <T>(fn: (tx: Tx) => Promise<T>) => db.$transaction(fn, { timeout: 30_000, maxWait: 15_000 });
export class UserError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
