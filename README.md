# AGORAND

Anti-snipe token launchpad on Elysium mainnet (chain 99901, gas in HYPE). Beta, unaudited.

```bash
pnpm install
pnpm dev
```

Web: http://localhost:3000. API: http://localhost:4000. No Docker, Postgres or Redis needed: the API starts its own Postgres and runs in **paper mode**, where trades and balances are simulated. Node 22 recommended.

## Layout

| Path | What |
|---|---|
| `apps/web` | Next.js 15, RainbowKit, wagmi |
| `apps/api` | Fastify, Prisma, BullMQ, indexer, ledger, transaction sender |
| `packages/shared` | Types, fee math, ABIs, constants |
| `packages/contracts` | Token, v4 hook, locker, factory (Foundry) |

## How it works

- **Launch** is one transaction: token, Uniswap v4 pool with the hook, full-range liquidity, position locked in a contract with no withdraw function. The same launch cannot be deployed twice.
- **Smart fee:** 25% in the first minute, falling to 1% at minute 10, plus volatility. This part is taken in HYPE and split between creator, cashback and platform. The drift surcharge against the Hyperliquid reference stays in the pool.
- **Ledger:** double entry, append-only (enforced by database triggers), idempotent, reconciled against the chain every 5 minutes.

## Commands

| Command | What |
|---|---|
| `pnpm typecheck` / `pnpm lint` / `pnpm build` | Checks and production builds |
| `pnpm test` | Shared and API tests on a real Postgres |
| `pnpm test:e2e` | Playwright, desktop and mobile, with a mocked injected wallet |
| `pnpm test:contracts` | Foundry. Run `pnpm --filter @agorand/contracts deps` once first |
| `pnpm --filter @agorand/api test:live-fork` | Live-mode API against a local fork of Elysium (needs Foundry) |
| `pnpm secrets` | Secret scan. Also runs before every commit |

To deploy, see [DEPLOY.md](DEPLOY.md). Variables are in [.env.example](.env.example).
