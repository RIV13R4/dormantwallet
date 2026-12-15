-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('ADMIN', 'VIEWER');

-- CreateEnum
CREATE TYPE "WalletKind" AS ENUM ('UNKNOWN', 'ACCOUNT', 'CONTRACT');

-- CreateEnum
CREATE TYPE "WalletClass" AS ENUM ('UNASSESSED', 'ACTIVE', 'DORMANT', 'LONG_DORMANT', 'DEEP_DORMANT', 'ANCIENT');

-- CreateEnum
CREATE TYPE "Confidence" AS ENUM ('NONE', 'LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "Direction" AS ENUM ('IN', 'OUT');

-- CreateEnum
CREATE TYPE "ScanType" AS ENUM ('HISTORICAL', 'INCREMENTAL');

-- CreateEnum
CREATE TYPE "ScanStatus" AS ENUM ('RUNNING', 'PAUSED', 'COMPLETED', 'FAILED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AlertType" AS ENUM ('REACTIVATED', 'INCOMING', 'OUTGOING', 'BALANCE_CHANGE');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "UserRole" NOT NULL DEFAULT 'VIEWER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastLoginAt" TIMESTAMP(3),

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "tokenHash" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("tokenHash")
);

-- CreateTable
CREATE TABLE "BlockchainNetwork" (
    "id" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "decimals" INTEGER NOT NULL,
    "model" TEXT NOT NULL,
    "priceId" TEXT NOT NULL,
    "implemented" BOOLEAN NOT NULL DEFAULT false,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "genesisAt" TIMESTAMP(3),
    "tipHeight" INTEGER,
    "tipAt" TIMESTAMP(3),
    "followHeight" INTEGER,
    "coverageNote" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "BlockchainNetwork_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BlockchainBlock" (
    "networkId" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "hash" TEXT NOT NULL,
    "time" TIMESTAMP(3) NOT NULL,
    "txCount" INTEGER NOT NULL,
    "addresses" INTEGER NOT NULL,
    "newWallets" INTEGER NOT NULL,
    "unaddressed" INTEGER NOT NULL DEFAULT 0,
    "source" TEXT NOT NULL,
    "scannedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BlockchainBlock_pkey" PRIMARY KEY ("networkId","height")
);

-- CreateTable
CREATE TABLE "Wallet" (
    "id" BIGSERIAL NOT NULL,
    "networkId" INTEGER NOT NULL,
    "address" TEXT NOT NULL,
    "kind" "WalletKind" NOT NULL DEFAULT 'UNKNOWN',
    "label" TEXT,
    "discoveredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "discoveryTx" TEXT,
    "seenFirstAt" TIMESTAMP(3) NOT NULL,
    "seenLastAt" TIMESTAMP(3) NOT NULL,
    "balance" DECIMAL(78,0),
    "totalReceived" DECIMAL(78,0),
    "valueEur" DECIMAL(24,2),
    "valueUsd" DECIMAL(24,2),
    "tokensEur" DECIMAL(24,2),
    "txCount" INTEGER,
    "balanceCheckedAt" TIMESTAMP(3),
    "firstActivityAt" TIMESTAMP(3),
    "lastActivityAt" TIMESTAMP(3),
    "lastIncomingAt" TIMESTAMP(3),
    "lastOutgoingAt" TIMESTAMP(3),
    "neverSpent" BOOLEAN,
    "historyComplete" BOOLEAN NOT NULL DEFAULT false,
    "historyCheckedAt" TIMESTAMP(3),
    "historyAttempts" INTEGER NOT NULL DEFAULT 0,
    "historyError" TEXT,
    "classification" "WalletClass" NOT NULL DEFAULT 'UNASSESSED',
    "spendClass" "WalletClass" NOT NULL DEFAULT 'UNASSESSED',
    "score" INTEGER,
    "confidence" "Confidence" NOT NULL DEFAULT 'NONE',
    "confidenceNote" TEXT,

    CONSTRAINT "Wallet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WalletBalance" (
    "id" BIGSERIAL NOT NULL,
    "walletId" BIGINT NOT NULL,
    "tokenId" INTEGER,
    "amount" DECIMAL(78,0) NOT NULL,
    "valueEur" DECIMAL(24,2),
    "observedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalletBalance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Token" (
    "id" SERIAL NOT NULL,
    "networkId" INTEGER NOT NULL,
    "contract" TEXT NOT NULL,
    "symbol" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "decimals" INTEGER NOT NULL,
    "priceEur" DECIMAL(38,18),
    "priceUsd" DECIMAL(38,18),
    "pricedAt" TIMESTAMP(3),

    CONSTRAINT "Token_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TokenPrice" (
    "id" BIGSERIAL NOT NULL,
    "networkId" INTEGER NOT NULL,
    "eur" DECIMAL(24,10) NOT NULL,
    "usd" DECIMAL(24,10) NOT NULL,
    "source" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TokenPrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Transaction" (
    "id" BIGSERIAL NOT NULL,
    "networkId" INTEGER NOT NULL,
    "hash" TEXT NOT NULL,
    "height" INTEGER,
    "time" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Transaction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WalletActivity" (
    "walletId" BIGINT NOT NULL,
    "transactionId" BIGINT NOT NULL,
    "direction" "Direction" NOT NULL,
    "amount" DECIMAL(78,0) NOT NULL,
    "time" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "WalletActivity_pkey" PRIMARY KEY ("walletId","transactionId")
);

-- CreateTable
CREATE TABLE "WalletDormancyScore" (
    "id" BIGSERIAL NOT NULL,
    "walletId" BIGINT NOT NULL,
    "score" INTEGER NOT NULL,
    "classification" "WalletClass" NOT NULL,
    "components" JSONB NOT NULL,
    "methodVersion" INTEGER NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalletDormancyScore_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntelligenceSource" (
    "id" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "lastSyncAt" TIMESTAMP(3),

    CONSTRAINT "IntelligenceSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Vulnerability" (
    "id" SERIAL NOT NULL,
    "identifier" TEXT NOT NULL,
    "sourceId" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "affectedSoftware" TEXT NOT NULL,
    "affectedVersions" TEXT,
    "severity" TEXT,
    "publishedAt" TIMESTAMP(3) NOT NULL,
    "evidenceUrl" TEXT NOT NULL,
    "confidence" "Confidence" NOT NULL DEFAULT 'MEDIUM',
    "status" TEXT NOT NULL DEFAULT 'UNREVIEWED',

    CONSTRAINT "Vulnerability_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SecurityIncident" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "sourceId" INTEGER,
    "organisation" TEXT NOT NULL,
    "technology" TEXT,
    "description" TEXT NOT NULL,
    "impact" TEXT,
    "remediation" TEXT,
    "publishedAt" TIMESTAMP(3) NOT NULL,
    "sourceUrl" TEXT NOT NULL,

    CONSTRAINT "SecurityIncident_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WalletRiskAssessment" (
    "id" BIGSERIAL NOT NULL,
    "walletId" BIGINT NOT NULL,
    "vulnerabilityId" INTEGER,
    "incidentId" INTEGER,
    "evidenceUrl" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalletRiskAssessment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScanJob" (
    "id" SERIAL NOT NULL,
    "networkId" INTEGER NOT NULL,
    "type" "ScanType" NOT NULL DEFAULT 'HISTORICAL',
    "status" "ScanStatus" NOT NULL DEFAULT 'RUNNING',
    "fromHeight" INTEGER NOT NULL,
    "toHeight" INTEGER NOT NULL,
    "step" INTEGER NOT NULL DEFAULT 1,
    "automatic" BOOLEAN NOT NULL DEFAULT false,
    "blocksDone" INTEGER NOT NULL DEFAULT 0,
    "blocksTotal" INTEGER NOT NULL,
    "addresses" INTEGER NOT NULL DEFAULT 0,
    "newWallets" INTEGER NOT NULL DEFAULT 0,
    "failures" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "ScanJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ScanCheckpoint" (
    "jobId" INTEGER NOT NULL,
    "nextHeight" INTEGER NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ScanCheckpoint_pkey" PRIMARY KEY ("jobId")
);

-- CreateTable
CREATE TABLE "Alert" (
    "id" BIGSERIAL NOT NULL,
    "walletId" BIGINT NOT NULL,
    "type" "AlertType" NOT NULL,
    "message" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "readAt" TIMESTAMP(3),

    CONSTRAINT "Alert_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Provider" (
    "id" SERIAL NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "limitations" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "minIntervalMs" INTEGER NOT NULL,
    "dailyQuota" INTEGER,
    "lastOkAt" TIMESTAMP(3),
    "lastErrorAt" TIMESTAMP(3),
    "lastError" TEXT,
    "coolUntil" TIMESTAMP(3),

    CONSTRAINT "Provider_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProviderUsage" (
    "providerId" INTEGER NOT NULL,
    "day" DATE NOT NULL,
    "requests" INTEGER NOT NULL DEFAULT 0,
    "errors" INTEGER NOT NULL DEFAULT 0,
    "rateLimited" INTEGER NOT NULL DEFAULT 0,
    "totalMs" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "ProviderUsage_pkey" PRIMARY KEY ("providerId","day")
);

-- CreateTable
CREATE TABLE "Setting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,

    CONSTRAINT "Setting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" BIGSERIAL NOT NULL,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "detail" JSONB,
    "ip" TEXT,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Session_expiresAt_idx" ON "Session"("expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "BlockchainNetwork_key_key" ON "BlockchainNetwork"("key");

-- CreateIndex
CREATE INDEX "BlockchainBlock_networkId_time_idx" ON "BlockchainBlock"("networkId", "time");

-- CreateIndex
CREATE INDEX "BlockchainBlock_scannedAt_idx" ON "BlockchainBlock"("scannedAt");

-- CreateIndex
CREATE INDEX "Wallet_valueEur_id_idx" ON "Wallet"("valueEur" DESC, "id");

-- CreateIndex
CREATE INDEX "Wallet_classification_valueEur_idx" ON "Wallet"("classification", "valueEur" DESC);

-- CreateIndex
CREATE INDEX "Wallet_spendClass_valueEur_idx" ON "Wallet"("spendClass", "valueEur" DESC);

-- CreateIndex
CREATE INDEX "Wallet_lastActivityAt_idx" ON "Wallet"("lastActivityAt");

-- CreateIndex
CREATE INDEX "Wallet_lastOutgoingAt_idx" ON "Wallet"("lastOutgoingAt");

-- CreateIndex
CREATE INDEX "Wallet_discoveredAt_idx" ON "Wallet"("discoveredAt");

-- CreateIndex
CREATE UNIQUE INDEX "Wallet_networkId_address_key" ON "Wallet"("networkId", "address");

-- CreateIndex
CREATE INDEX "WalletBalance_walletId_tokenId_observedAt_idx" ON "WalletBalance"("walletId", "tokenId", "observedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Token_networkId_contract_key" ON "Token"("networkId", "contract");

-- CreateIndex
CREATE INDEX "TokenPrice_networkId_at_idx" ON "TokenPrice"("networkId", "at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "Transaction_networkId_hash_key" ON "Transaction"("networkId", "hash");

-- CreateIndex
CREATE INDEX "WalletActivity_walletId_time_idx" ON "WalletActivity"("walletId", "time" DESC);

-- CreateIndex
CREATE INDEX "WalletActivity_transactionId_idx" ON "WalletActivity"("transactionId");

-- CreateIndex
CREATE INDEX "WalletDormancyScore_walletId_at_idx" ON "WalletDormancyScore"("walletId", "at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "IntelligenceSource_key_key" ON "IntelligenceSource"("key");

-- CreateIndex
CREATE UNIQUE INDEX "Vulnerability_identifier_key" ON "Vulnerability"("identifier");

-- CreateIndex
CREATE UNIQUE INDEX "SecurityIncident_name_key" ON "SecurityIncident"("name");

-- CreateIndex
CREATE INDEX "WalletRiskAssessment_walletId_idx" ON "WalletRiskAssessment"("walletId");

-- CreateIndex
CREATE INDEX "ScanJob_networkId_status_idx" ON "ScanJob"("networkId", "status");

-- CreateIndex
CREATE INDEX "Alert_createdAt_idx" ON "Alert"("createdAt" DESC);

-- CreateIndex
CREATE INDEX "Alert_readAt_idx" ON "Alert"("readAt");

-- CreateIndex
CREATE UNIQUE INDEX "Provider_key_key" ON "Provider"("key");

-- CreateIndex
CREATE INDEX "AuditLog_at_idx" ON "AuditLog"("at" DESC);

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BlockchainBlock" ADD CONSTRAINT "BlockchainBlock_networkId_fkey" FOREIGN KEY ("networkId") REFERENCES "BlockchainNetwork"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Wallet" ADD CONSTRAINT "Wallet_networkId_fkey" FOREIGN KEY ("networkId") REFERENCES "BlockchainNetwork"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletBalance" ADD CONSTRAINT "WalletBalance_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletBalance" ADD CONSTRAINT "WalletBalance_tokenId_fkey" FOREIGN KEY ("tokenId") REFERENCES "Token"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Token" ADD CONSTRAINT "Token_networkId_fkey" FOREIGN KEY ("networkId") REFERENCES "BlockchainNetwork"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TokenPrice" ADD CONSTRAINT "TokenPrice_networkId_fkey" FOREIGN KEY ("networkId") REFERENCES "BlockchainNetwork"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_networkId_fkey" FOREIGN KEY ("networkId") REFERENCES "BlockchainNetwork"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletActivity" ADD CONSTRAINT "WalletActivity_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletActivity" ADD CONSTRAINT "WalletActivity_transactionId_fkey" FOREIGN KEY ("transactionId") REFERENCES "Transaction"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletDormancyScore" ADD CONSTRAINT "WalletDormancyScore_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Vulnerability" ADD CONSTRAINT "Vulnerability_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "IntelligenceSource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SecurityIncident" ADD CONSTRAINT "SecurityIncident_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "IntelligenceSource"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletRiskAssessment" ADD CONSTRAINT "WalletRiskAssessment_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletRiskAssessment" ADD CONSTRAINT "WalletRiskAssessment_vulnerabilityId_fkey" FOREIGN KEY ("vulnerabilityId") REFERENCES "Vulnerability"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WalletRiskAssessment" ADD CONSTRAINT "WalletRiskAssessment_incidentId_fkey" FOREIGN KEY ("incidentId") REFERENCES "SecurityIncident"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScanJob" ADD CONSTRAINT "ScanJob_networkId_fkey" FOREIGN KEY ("networkId") REFERENCES "BlockchainNetwork"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ScanCheckpoint" ADD CONSTRAINT "ScanCheckpoint_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ScanJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Alert" ADD CONSTRAINT "Alert_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "Wallet"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProviderUsage" ADD CONSTRAINT "ProviderUsage_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "Provider"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Timestamps are stored without a zone and always mean UTC.
ALTER ROLE CURRENT_USER SET timezone = 'UTC';

-- Work queues of the balance and analysis workers.
CREATE INDEX "Wallet_balance_pending" ON "Wallet" ("networkId", "id") WHERE "balanceCheckedAt" IS NULL;
CREATE INDEX "Wallet_history_pending" ON "Wallet" ("networkId", "valueEur" DESC) WHERE "historyCheckedAt" IS NULL AND "kind" <> 'CONTRACT';
CREATE INDEX "Wallet_recheck" ON "Wallet" ("networkId", "balanceCheckedAt") WHERE "valueEur" > 0;
