import { execFileSync } from "node:child_process";
import { existsSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import EmbeddedPostgres from "embedded-postgres";
/** A real Postgres from npm, so local dev and tests need no Docker. */
export async function startPg(name: string, port: number, fresh = false) {
  const dir = resolve(".data", name);
  if (fresh) rmSync(dir, { recursive: true, force: true });
  const pg = new EmbeddedPostgres({ databaseDir: dir, user: "postgres", password: "postgres", port, persistent: !fresh, onLog: () => undefined, onError: () => undefined, initdbFlags: ["--encoding=UTF8", "--locale=C"] });
  if (!existsSync(resolve(dir, "PG_VERSION"))) await pg.initialise();
  await pg.start();
  await pg.createDatabase("agorand").catch(() => undefined);
  const url = `postgresql://postgres:postgres@localhost:${port}/agorand?connection_limit=20`;
  execFileSync("npx", ["prisma", "migrate", "deploy"], { env: { ...process.env, DATABASE_URL: url }, stdio: ["ignore", "ignore", "inherit"] });
  return { pg, url };
}
