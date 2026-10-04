-- CreateEnum
CREATE TYPE "IntegrationSide" AS ENUM ('CRM', 'DMS');

-- CreateEnum
CREATE TYPE "IntegrationStatus" AS ENUM ('NOT_TESTED', 'CONNECTED', 'ERROR');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "DataSource" ADD VALUE 'VINSOLUTIONS';
ALTER TYPE "DataSource" ADD VALUE 'ELEAD';
ALTER TYPE "DataSource" ADD VALUE 'DEALERSOCKET';
ALTER TYPE "DataSource" ADD VALUE 'CDK';
ALTER TYPE "DataSource" ADD VALUE 'REYNOLDS';
ALTER TYPE "DataSource" ADD VALUE 'PBS';
ALTER TYPE "DataSource" ADD VALUE 'DEALERTRACK';
ALTER TYPE "DataSource" ADD VALUE 'HUBSPOT';
ALTER TYPE "DataSource" ADD VALUE 'SALESFORCE';

-- CreateTable
CREATE TABLE "IntegrationConnection" (
    "id" TEXT NOT NULL,
    "dealershipId" TEXT NOT NULL,
    "side" "IntegrationSide" NOT NULL,
    "provider" "DataSource" NOT NULL,
    "ciphertext" TEXT,
    "keyId" TEXT,
    "savedFields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" "IntegrationStatus" NOT NULL DEFAULT 'NOT_TESTED',
    "lastTestedAt" TIMESTAMP(3),
    "lastSyncAt" TIMESTAMP(3),
    "syncCursor" TEXT,
    "lastError" TEXT,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IntegrationConnection_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "IntegrationConnection_keyId_idx" ON "IntegrationConnection"("keyId");

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationConnection_dealershipId_side_key" ON "IntegrationConnection"("dealershipId", "side");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_dealershipId_source_externalId_key" ON "Customer"("dealershipId", "source", "externalId");

-- CreateIndex
CREATE UNIQUE INDEX "Vehicle_dealershipId_source_externalId_key" ON "Vehicle"("dealershipId", "source", "externalId");

-- AddForeignKey
ALTER TABLE "IntegrationConnection" ADD CONSTRAINT "IntegrationConnection_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

