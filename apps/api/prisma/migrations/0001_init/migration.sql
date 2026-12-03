-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateTable
CREATE TABLE "Setting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,

    CONSTRAINT "Setting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "address" TEXT,
    "nonce" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "address" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("address")
);

-- CreateTable
CREATE TABLE "Token" (
    "id" TEXT NOT NULL,
    "launchKey" TEXT NOT NULL,
    "idemKey" TEXT,
    "address" TEXT,
    "creator" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "imageUrl" TEXT NOT NULL DEFAULT '',
    "x" TEXT,
    "telegram" TEXT,
    "website" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "error" TEXT,
    "privateMinutes" INTEGER NOT NULL DEFAULT 0,
    "streamDays" INTEGER,
    "streamPrice" DECIMAL(78,0),
    "hypeLiquidity" DECIMAL(78,0) NOT NULL,
    "launchFee" DECIMAL(78,0) NOT NULL DEFAULT 0,
    "poolId" TEXT,
    "positionId" TEXT,
    "txHash" TEXT,
    "blockNumber" BIGINT,
    "launchedAt" TIMESTAMP(3),
    "openAt" TIMESTAMP(3),
    "curve" JSONB,
    "reserveHype" DECIMAL(78,0) NOT NULL DEFAULT 0,
    "reserveToken" DECIMAL(78,0) NOT NULL DEFAULT 0,
    "priceHype" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "tick" INTEGER NOT NULL DEFAULT 0,
    "volAcc" INTEGER NOT NULL DEFAULT 0,
    "volAt" INTEGER NOT NULL DEFAULT 0,
    "refTick" INTEGER,
    "refAt" INTEGER NOT NULL DEFAULT 0,
    "anchorUsd" DOUBLE PRECISION,
    "hlMarket" TEXT,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "flagged" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Token_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Swap" (
    "id" TEXT NOT NULL,
    "tokenId" TEXT NOT NULL,
    "txHash" TEXT NOT NULL,
    "logIndex" INTEGER NOT NULL,
    "blockNumber" BIGINT NOT NULL,
    "blockHash" TEXT NOT NULL,
    "ts" TIMESTAMP(3) NOT NULL,
    "trader" TEXT NOT NULL,
    "isBuy" BOOLEAN NOT NULL,
    "hypeGross" DECIMAL(78,0) NOT NULL,
    "tokenAmount" DECIMAL(78,0) NOT NULL,
    "hookFee" DECIMAL(78,0) NOT NULL,
    "sniperTax" DECIMAL(78,0) NOT NULL,
    "hookFeePips" INTEGER NOT NULL,
    "lpFeePips" INTEGER NOT NULL,
    "priceHype" DOUBLE PRECISION NOT NULL,
    "tick" INTEGER NOT NULL,
    "orphaned" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Swap_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Transfer" (
    "id" TEXT NOT NULL,
    "tokenId" TEXT NOT NULL,
    "from" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "amount" DECIMAL(78,0) NOT NULL,
    "txHash" TEXT NOT NULL,
    "logIndex" INTEGER NOT NULL,
    "blockNumber" BIGINT NOT NULL,
    "blockHash" TEXT NOT NULL,
    "orphaned" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "Transfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerTx" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "ref" TEXT,
    "blockNumber" BIGINT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LedgerTx_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LedgerEntry" (
    "id" BIGSERIAL NOT NULL,
    "txId" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "asset" TEXT NOT NULL,
    "amount" DECIMAL(78,0) NOT NULL,

    CONSTRAINT "LedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Deposit" (
    "txHash" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "amount" DECIMAL(78,0) NOT NULL,
    "blockNumber" BIGINT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Deposit_pkey" PRIMARY KEY ("txHash")
);

-- CreateTable
CREATE TABLE "Payout" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "asset" TEXT NOT NULL,
    "amount" DECIMAL(78,0) NOT NULL,
    "kind" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "txHash" TEXT,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payout_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OutboundTx" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "data" TEXT NOT NULL DEFAULT '0x',
    "value" DECIMAL(78,0) NOT NULL,
    "meta" JSONB NOT NULL,
    "nonce" INTEGER,
    "hashes" TEXT[],
    "feeCap" DECIMAL(78,0),
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "txHash" TEXT,
    "result" JSONB,
    "error" TEXT,
    "blockNumber" BIGINT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "signedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "OutboundTx_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StreamListing" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "tokenId" TEXT NOT NULL,
    "seller" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "days" INTEGER NOT NULL,
    "price" DECIMAL(78,0) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "endsAt" TIMESTAMP(3),
    "highBid" DECIMAL(78,0),
    "highBidder" TEXT,
    "bids" INTEGER NOT NULL DEFAULT 0,
    "buyer" TEXT,
    "rightStart" TIMESTAMP(3),
    "rightEnd" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StreamListing_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IndexOp" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "address" TEXT,
    "kind" TEXT NOT NULL,
    "amount" DECIMAL(78,0) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "plan" JSONB,
    "result" JSONB,
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "doneAt" TIMESTAMP(3),

    CONSTRAINT "IndexOp_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IndexTarget" (
    "tokenId" TEXT NOT NULL,
    "weightBps" INTEGER NOT NULL,

    CONSTRAINT "IndexTarget_pkey" PRIMARY KEY ("tokenId")
);

-- CreateTable
CREATE TABLE "IndexNav" (
    "id" BIGSERIAL NOT NULL,
    "ts" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "nav" DECIMAL(78,0) NOT NULL,
    "share" DECIMAL(78,0) NOT NULL,

    CONSTRAINT "IndexNav_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PrivateRound" (
    "tokenId" TEXT NOT NULL,
    "closesAt" TIMESTAMP(3) NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "spent" DECIMAL(78,0) NOT NULL DEFAULT 0,
    "received" DECIMAL(78,0) NOT NULL DEFAULT 0,
    "error" TEXT,

    CONSTRAINT "PrivateRound_pkey" PRIMARY KEY ("tokenId")
);

-- CreateTable
CREATE TABLE "PrivateCommit" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "tokenId" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "amount" DECIMAL(78,0) NOT NULL,
    "tokens" DECIMAL(78,0) NOT NULL DEFAULT 0,
    "refund" DECIMAL(78,0) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'OPEN',

    CONSTRAINT "PrivateCommit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Checkpoint" (
    "block" BIGINT NOT NULL,
    "hash" TEXT NOT NULL,

    CONSTRAINT "Checkpoint_pkey" PRIMARY KEY ("block")
);

-- CreateTable
CREATE TABLE "Recon" (
    "id" BIGSERIAL NOT NULL,
    "ts" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "block" BIGINT,
    "asset" TEXT NOT NULL,
    "onchain" DECIMAL(78,0) NOT NULL,
    "ledger" DECIMAL(78,0) NOT NULL,
    "ok" BOOLEAN NOT NULL,

    CONSTRAINT "Recon_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Alert" (
    "id" TEXT NOT NULL,
    "level" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "ts" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Alert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PaperBalance" (
    "address" TEXT NOT NULL,
    "asset" TEXT NOT NULL,
    "amount" DECIMAL(78,0) NOT NULL,

    CONSTRAINT "PaperBalance_pkey" PRIMARY KEY ("address","asset")
);

-- CreateIndex
CREATE UNIQUE INDEX "Token_launchKey_key" ON "Token"("launchKey");

-- CreateIndex
CREATE UNIQUE INDEX "Token_address_key" ON "Token"("address");

-- CreateIndex
CREATE UNIQUE INDEX "Token_poolId_key" ON "Token"("poolId");

-- CreateIndex
CREATE INDEX "Token_status_launchedAt_idx" ON "Token"("status", "launchedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Token_creator_idemKey_key" ON "Token"("creator", "idemKey");

-- CreateIndex
CREATE INDEX "Swap_tokenId_ts_idx" ON "Swap"("tokenId", "ts");

-- CreateIndex
CREATE INDEX "Swap_trader_ts_idx" ON "Swap"("trader", "ts");

-- CreateIndex
CREATE INDEX "Swap_ts_idx" ON "Swap"("ts");

-- CreateIndex
CREATE UNIQUE INDEX "Swap_txHash_logIndex_blockHash_key" ON "Swap"("txHash", "logIndex", "blockHash");

-- CreateIndex
CREATE INDEX "Transfer_tokenId_to_idx" ON "Transfer"("tokenId", "to");

-- CreateIndex
CREATE INDEX "Transfer_tokenId_from_idx" ON "Transfer"("tokenId", "from");

-- CreateIndex
CREATE UNIQUE INDEX "Transfer_txHash_logIndex_blockHash_key" ON "Transfer"("txHash", "logIndex", "blockHash");

-- CreateIndex
CREATE UNIQUE INDEX "LedgerTx_key_key" ON "LedgerTx"("key");

-- CreateIndex
CREATE INDEX "LedgerTx_kind_createdAt_idx" ON "LedgerTx"("kind", "createdAt");

-- CreateIndex
CREATE INDEX "LedgerEntry_account_asset_idx" ON "LedgerEntry"("account", "asset");

-- CreateIndex
CREATE INDEX "LedgerEntry_txId_idx" ON "LedgerEntry"("txId");

-- CreateIndex
CREATE UNIQUE INDEX "Payout_key_key" ON "Payout"("key");

-- CreateIndex
CREATE INDEX "Payout_status_createdAt_idx" ON "Payout"("status", "createdAt");

-- CreateIndex
CREATE INDEX "Payout_address_createdAt_idx" ON "Payout"("address", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "OutboundTx_key_key" ON "OutboundTx"("key");

-- CreateIndex
CREATE UNIQUE INDEX "OutboundTx_nonce_key" ON "OutboundTx"("nonce");

-- CreateIndex
CREATE INDEX "OutboundTx_status_createdAt_idx" ON "OutboundTx"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "StreamListing_key_key" ON "StreamListing"("key");

-- CreateIndex
CREATE INDEX "StreamListing_tokenId_status_idx" ON "StreamListing"("tokenId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "IndexOp_key_key" ON "IndexOp"("key");

-- CreateIndex
CREATE INDEX "IndexOp_status_createdAt_idx" ON "IndexOp"("status", "createdAt");

-- CreateIndex
CREATE INDEX "IndexNav_ts_idx" ON "IndexNav"("ts");

-- CreateIndex
CREATE UNIQUE INDEX "PrivateCommit_key_key" ON "PrivateCommit"("key");

-- CreateIndex
CREATE UNIQUE INDEX "PrivateCommit_tokenId_address_key" ON "PrivateCommit"("tokenId", "address");

-- CreateIndex
CREATE INDEX "Recon_ts_idx" ON "Recon"("ts");

-- AddForeignKey
ALTER TABLE "Swap" ADD CONSTRAINT "Swap_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "Token"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transfer" ADD CONSTRAINT "Transfer_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "Token"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "LedgerEntry" ADD CONSTRAINT "LedgerEntry_txId_fkey" FOREIGN KEY ("txId") REFERENCES "LedgerTx"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StreamListing" ADD CONSTRAINT "StreamListing_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "Token"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrivateRound" ADD CONSTRAINT "PrivateRound_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "Token"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PrivateCommit" ADD CONSTRAINT "PrivateCommit_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "PrivateRound"("tokenId") ON DELETE RESTRICT ON UPDATE CASCADE;


-- The ledger is append-only, and every transaction must balance to zero per asset.
CREATE FUNCTION agorand_no_change() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'ledger is append-only'; END $$ LANGUAGE plpgsql;
CREATE TRIGGER ledger_entry_immutable BEFORE UPDATE OR DELETE ON "LedgerEntry" FOR EACH ROW EXECUTE FUNCTION agorand_no_change();
CREATE TRIGGER ledger_tx_immutable BEFORE UPDATE OR DELETE ON "LedgerTx" FOR EACH ROW EXECUTE FUNCTION agorand_no_change();
CREATE FUNCTION agorand_balanced() RETURNS trigger AS $$ BEGIN
  IF EXISTS (SELECT 1 FROM "LedgerEntry" WHERE "txId" = NEW."txId" GROUP BY asset HAVING SUM(amount) <> 0) THEN RAISE EXCEPTION 'unbalanced ledger transaction %', NEW."txId"; END IF;
  RETURN NULL; END $$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER ledger_balanced AFTER INSERT ON "LedgerEntry" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION agorand_balanced();
