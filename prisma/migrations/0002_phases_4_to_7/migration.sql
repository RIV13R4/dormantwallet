-- AlterEnum
ALTER TYPE "AlertType" ADD VALUE 'TOKEN_MOVEMENT';

-- AlterTable
ALTER TABLE "IntelligenceSource" ADD COLUMN     "lastError" TEXT,
ADD COLUMN     "note" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Vulnerability" ADD COLUMN     "category" TEXT NOT NULL DEFAULT 'OTHER',
ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "cvss" DECIMAL(3,1),
ADD COLUMN     "fixedIn" TEXT,
ADD COLUMN     "modifiedAt" TIMESTAMP(3),
ADD COLUMN     "references" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "reviewNote" TEXT,
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "SecurityIncident" ADD COLUMN     "category" TEXT NOT NULL DEFAULT 'OTHER',
ADD COLUMN     "confidence" "Confidence" NOT NULL DEFAULT 'MEDIUM',
ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "references" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "reviewNote" TEXT,
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'UNREVIEWED',
ADD COLUMN     "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

-- AlterTable
ALTER TABLE "WalletRiskAssessment" ADD COLUMN     "createdBy" TEXT NOT NULL;

-- CreateIndex
CREATE INDEX "Vulnerability_publishedAt_idx" ON "Vulnerability"("publishedAt" DESC);

-- CreateIndex
CREATE INDEX "SecurityIncident_publishedAt_idx" ON "SecurityIncident"("publishedAt" DESC);

