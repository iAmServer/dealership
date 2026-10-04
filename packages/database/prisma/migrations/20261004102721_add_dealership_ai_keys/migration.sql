-- CreateEnum
CREATE TYPE "AIKeyStatus" AS ENUM ('ACTIVE', 'UNVERIFIED', 'INVALID');

-- CreateTable
CREATE TABLE "DealershipAIKey" (
    "id" TEXT NOT NULL,
    "dealershipId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "ciphertext" TEXT NOT NULL,
    "keyId" TEXT NOT NULL,
    "last4" TEXT NOT NULL,
    "status" "AIKeyStatus" NOT NULL,
    "lastVerifiedAt" TIMESTAMP(3),
    "updatedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DealershipAIKey_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "DealershipAIKey_keyId_idx" ON "DealershipAIKey"("keyId");

-- CreateIndex
CREATE UNIQUE INDEX "DealershipAIKey_dealershipId_provider_key" ON "DealershipAIKey"("dealershipId", "provider");

-- AddForeignKey
ALTER TABLE "DealershipAIKey" ADD CONSTRAINT "DealershipAIKey_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE CASCADE ON UPDATE CASCADE;
