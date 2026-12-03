# Deploying AGORAND

Start in paper mode (steps 1 to 3). It needs no keys and moves no money. Go live (steps 4 to 6) only after that works.

| Part | Where | Folder |
|---|---|---|
| Web (Next.js) | Vercel | `apps/web` |
| API, indexer, jobs | Railway | repo root (`Dockerfile`) |
| Contracts | Elysium mainnet, chain 99901 | `packages/contracts` |

## 1. API on Railway

1. New project, "Deploy from GitHub repo", pick this repo. `railway.json` selects the Dockerfile.
2. Add **PostgreSQL** and **Redis** to the project.
3. Set variables on the API service:

| Variable | Value |
|---|---|
| `MODE` | `paper` |
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
| `REDIS_URL` | `${{Redis.REDIS_URL}}` |
| `SESSION_SECRET` | output of `openssl rand -base64 48` |
| `SIWE_DOMAIN` | your web host, for example `agorand.vercel.app` (no `https://`) |
| `ADMIN_WALLETS` | your admin wallet addresses, comma separated |
| `BLOB_READ_WRITE_TOKEN` | from step 2. Without it, token images vanish on every redeploy |

4. Settings, Networking, "Generate domain". Open `https://<api-domain>/health`; it returns `{"ok":true}`. Migrations run on every start.

Keep **one replica**. The transaction sender and the indexer are single-flight inside one process.

## 2. Web on Vercel

1. Import the repo. Set **Root Directory** to `apps/web` and keep "Include files outside the root directory" on.
2. Set variables, then deploy:

| Variable | Value |
|---|---|
| `NEXT_PUBLIC_API_URL` | `https://<api-domain>` |
| `NEXT_PUBLIC_WS_URL` | `wss://<api-domain>/ws` |
| `NEXT_PUBLIC_SITE_URL` | `https://<web-domain>` |
| `NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID` | project ID from Reown. Without it, WalletConnect is not offered |
| `NEXT_PUBLIC_ELYSIUM_EXPLORER_URL` | the explorer you trust. Without it, hashes show without links |
| `NEXT_PUBLIC_X_URL` | your X profile |

3. Create a **Blob** store (Storage tab) and copy its token to Railway as `BLOB_READ_WRITE_TOKEN`.
4. `NEXT_PUBLIC_*` values are baked in at build time. Redeploy after changing them.

The browser talks to `/api/*` on the web domain and Vercel forwards it, so the session cookie is first-party. WebSockets connect straight to Railway. `SIWE_DOMAIN` must equal the host in the address bar, so preview deployments cannot sign in.

## 3. Check paper mode

Open the site, connect a wallet, sign in, launch a token, trade it. The app shows "Paper mode" and the homepage marks its numbers as simulated.

## 4. Contracts

Needs [Foundry](https://getfoundry.sh). Run on your own computer, from `packages/contracts`.

1. Get the pinned Uniswap sources and run the tests, including the ones on a fork of real Elysium:

```bash
sh install-deps.sh
forge test --no-dynamic-test-linking
ELYSIUM_FORK_RPC=https://rpc.elysium.kinetiq.xyz forge test --no-dynamic-test-linking
```

2. Fund the deployer with HYPE on Elysium. The simulated cost was about 10 million gas, roughly 0.01 HYPE at 1 gwei.
3. Put `DEPLOYER_PRIVATE_KEY`, `V4_POOL_MANAGER`, `V4_POSITION_MANAGER`, `COMPANY_WALLET_ADDRESS` and optionally `LAUNCH_FEE_WEI` in your shell for this session only. The deployer becomes the hook owner.
4. Simulate, then broadcast:

```bash
forge script script/Deploy.s.sol --rpc-url https://rpc.elysium.kinetiq.xyz
forge script script/Deploy.s.sol --rpc-url https://rpc.elysium.kinetiq.xyz --broadcast
```

5. Write down `HOOK_ADDRESS`, `LOCKER_ADDRESS` and `FACTORY_ADDRESS`. For `START_BLOCK`, open the deploy transaction on the explorer and use its **L2** block number.
6. Verify the source if your explorer has a Blockscout-style API. This has not been tried on an Elysium explorer:

```bash
forge verify-contract <address> src/AgorandFactory.sol:AgorandFactory --verifier blockscout --verifier-url <explorer>/api --rpc-url https://rpc.elysium.kinetiq.xyz --guess-constructor-args
```

Move ownership to a hardware wallet or multisig with `transferOwnership(address)` on the hook.

## 5. Go live

1. **Use a new, empty Postgres.** A database is tied to the mode it was first started in.
2. Fund the company wallet with HYPE **before** `START_BLOCK`. On first start, the balance one block earlier is booked as platform funds, and gas is paid only from those. If you fund it later, set `START_BLOCK` to a block after the funding and before the first launch. HYPE that arrives afterwards without a matching deposit goes to `suspense` and cannot pay for gas.
3. On Railway set `MODE=live`, `COMPANY_WALLET_PRIVATE_KEY`, `FACTORY_ADDRESS`, `HOOK_ADDRESS`, `LOCKER_ADDRESS`, `START_BLOCK`, `ELYSIUM_EXPLORER_URL`. Optional: `ORACLE_ENABLED=true`, `ALERT_WEBHOOK_URL`, `TOKEN_ADDRESS`.
4. The API refuses to start in live mode if the v4 contracts do not answer, the addresses do not match, or the key is not the key of `COMPANY_WALLET_ADDRESS`.
5. Launch one token with a small amount and trade it before telling anyone.

The company key lives in Railway variables only. Never put it in Vercel, in a file in this repo or in a chat. **Use the company wallet for nothing else:** a transaction sent from it outside the API makes the sender stop and raise an alert, by design.

## 6. Running it

- **Kill switch and pauses:** Admin page.
- **Reconciliation** runs every 5 minutes. If the wallet holds less than the ledger says, payouts, the index and the private window pause and admins are alerted. A surplus is booked to a `suspense` account and does not pause anything, otherwise anyone could stop the platform by sending dust.
- **On-chain fee settings** are owner transactions: `setDefaultCurve` on the hook, `setLaunchFee` on the factory. They apply to future launches only. Existing pools keep the curve they launched with.
- **Back up Postgres.** It holds who owns what.

## Before real users

- The contracts are **unaudited**. Keep `AUDITED=false` until that changes.
- Balances, the index and private-window deposits are **custodial**. They sit in the company wallet, and one private key controls all of it. Get legal advice for the places you serve.
- The API trusts `X-Forwarded-For` for per-IP rate limits. Someone calling the Railway domain directly can fake it. Per-wallet caps still apply.
