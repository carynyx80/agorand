import { defineConfig, devices } from "@playwright/test";
const API = "http://localhost:4100";
export default defineConfig({
  testDir: "e2e", timeout: 90_000, workers: 1, retries: 0, reporter: "list", expect: { timeout: 15_000 },
  use: { baseURL: "http://localhost:3100", trace: "retain-on-failure" },
  projects: [{ name: "desktop", use: { ...devices["Desktop Chrome"] } }, { name: "mobile", use: { ...devices["Pixel 7"] } }],
  webServer: [
    { command: "pnpm --filter @agorand/api dev", cwd: "../..", url: `${API}/health`, timeout: 120_000, reuseExistingServer: !process.env.CI, env: { PORT: "4100", SIWE_DOMAIN: "localhost:3100", DEV_PG_PORT: "54332", DEV_FRESH: "true", DEV_NO_WATCH: "1", NODE_ENV: "test", MODE: "paper", DATABASE_URL: "", ADMIN_WALLETS: "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266" } },
    { command: "pnpm exec next build && pnpm exec next start --port 3100", url: "http://localhost:3100", timeout: 300_000, reuseExistingServer: !process.env.CI, env: { NEXT_PUBLIC_API_URL: API, NEXT_PUBLIC_WS_URL: "ws://localhost:4100/ws", NEXT_PUBLIC_SITE_URL: "http://localhost:3100" } },
  ],
});
