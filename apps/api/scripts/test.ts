import { spawnSync } from "node:child_process";
import { startPg } from "./pg";
const { pg, url } = await startPg("test", 54330, true);
const r = spawnSync("npx", ["vitest", "run", ...process.argv.slice(2)], { stdio: "inherit", env: { ...process.env, DATABASE_URL: url, NODE_ENV: "test", MODE: "paper" } });
await pg.stop();
process.exit(r.status ?? 1);
