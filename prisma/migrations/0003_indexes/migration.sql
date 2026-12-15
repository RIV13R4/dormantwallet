CREATE INDEX "Alert_walletId_createdAt_idx" ON "Alert"("walletId", "createdAt" DESC);
CREATE INDEX "WalletDormancyScore_at_idx" ON "WalletDormancyScore"("at");
CREATE INDEX "Wallet_networkId_spendClass_valueEur_idx" ON "Wallet"("networkId", "spendClass", "valueEur" DESC);
-- Partial and operator-class indexes: Prisma cannot describe them, so they live only here.
CREATE INDEX "Wallet_reactivation" ON "Wallet" ("networkId", "balanceCheckedAt") WHERE "spendClass" NOT IN ('ACTIVE', 'UNASSESSED') AND "valueEur" > 0 AND "label" IS NULL;
CREATE INDEX "Wallet_history_moved" ON "Wallet" ("networkId") WHERE "historyCheckedAt" IS NULL AND "kind" <> 'CONTRACT' AND "classification" <> 'UNASSESSED';
CREATE INDEX "Wallet_assessed" ON "Wallet" ("id") WHERE "classification" <> 'UNASSESSED';
CREATE INDEX "Wallet_recent_finds" ON "Wallet" ("historyCheckedAt" DESC NULLS LAST) WHERE "spendClass" NOT IN ('ACTIVE', 'UNASSESSED');
CREATE INDEX "Wallet_address_prefix" ON "Wallet" ("address" text_pattern_ops);
