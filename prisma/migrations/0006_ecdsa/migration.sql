-- CreateTable
CREATE TABLE "EcdsaAnalysis" (
    "id" SERIAL NOT NULL,
    "networkId" INTEGER NOT NULL,
    "address" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "txCount" INTEGER,
    "sigCount" INTEGER,
    "error" TEXT,
    "viewedAt" TIMESTAMP(3),
    "result" JSONB,

    CONSTRAINT "EcdsaAnalysis_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "EcdsaAnalysis_updatedAt_idx" ON "EcdsaAnalysis"("updatedAt" DESC);

-- CreateIndex
CREATE INDEX "EcdsaAnalysis_status_idx" ON "EcdsaAnalysis"("status");

-- AddForeignKey
ALTER TABLE "EcdsaAnalysis" ADD CONSTRAINT "EcdsaAnalysis_networkId_fkey" FOREIGN KEY ("networkId") REFERENCES "BlockchainNetwork"("id") ON DELETE CASCADE ON UPDATE CASCADE;
