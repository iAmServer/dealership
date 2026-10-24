-- CreateEnum
CREATE TYPE "DealStructure" AS ENUM ('CASH', 'FINANCE', 'LEASE');

-- CreateEnum
CREATE TYPE "Fulfilment" AS ENUM ('PICKUP', 'DELIVERY');

-- CreateEnum
CREATE TYPE "DealStatus" AS ENUM ('AGREED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CreditCheckStatus" AS ENUM ('PENDING', 'CONSENTED', 'DECLINED');

-- CreateEnum
CREATE TYPE "ConsentVia" AS ENUM ('CHAT', 'VOICE');

-- AlterEnum
ALTER TYPE "LeadStatus" ADD VALUE 'DEAL_AGREED';

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "requested" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ClosingSettings" (
    "dealershipId" TEXT NOT NULL,
    "creditApplicationUrl" TEXT,
    "deliveryEnabled" BOOLEAN NOT NULL DEFAULT false,
    "deliveryFee" DECIMAL(12,2),
    "deliveryArea" TEXT,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClosingSettings_pkey" PRIMARY KEY ("dealershipId")
);

-- CreateTable
CREATE TABLE "ProtectionProduct" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "price" DECIMAL(12,2) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProtectionProduct_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Deal" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "conversationId" TEXT,
    "vehicleId" TEXT NOT NULL,
    "vehicleLabel" TEXT NOT NULL,
    "structure" "DealStructure" NOT NULL,
    "listPrice" DECIMAL(12,2) NOT NULL,
    "discount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "products" JSONB NOT NULL,
    "fulfilment" "Fulfilment" NOT NULL,
    "deliveryFee" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "deliveryAddress" TEXT,
    "tradeValue" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "down" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "termMonths" INTEGER,
    "frequency" TEXT,
    "apr" DECIMAL(5,2),
    "payment" DECIMAL(12,2),
    "totals" JSONB NOT NULL,
    "preferredTiming" TEXT,
    "status" "DealStatus" NOT NULL DEFAULT 'AGREED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Deal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CreditCheckRequest" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "leadId" TEXT NOT NULL,
    "conversationId" TEXT NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "destination" TEXT NOT NULL,
    "statement" TEXT NOT NULL,
    "statementVersion" INTEGER NOT NULL,
    "locale" TEXT NOT NULL,
    "status" "CreditCheckStatus" NOT NULL DEFAULT 'PENDING',
    "customerReply" TEXT,
    "aiRunId" TEXT,
    "consentVia" "ConsentVia",
    "consentedAt" TIMESTAMP(3),
    "notificationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CreditCheckRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProtectionProduct_dealershipId_active_sortOrder_idx" ON "ProtectionProduct"("dealershipId", "active", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "ProtectionProduct_dealershipId_id_key" ON "ProtectionProduct"("dealershipId", "id");

-- CreateIndex
CREATE INDEX "Deal_dealershipId_leadId_status_idx" ON "Deal"("dealershipId", "leadId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "Deal_dealershipId_id_key" ON "Deal"("dealershipId", "id");

-- CreateIndex
CREATE INDEX "CreditCheckRequest_dealershipId_conversationId_createdAt_idx" ON "CreditCheckRequest"("dealershipId", "conversationId", "createdAt");

-- CreateIndex
CREATE INDEX "CreditCheckRequest_dealershipId_leadId_idx" ON "CreditCheckRequest"("dealershipId", "leadId");

-- CreateIndex
CREATE UNIQUE INDEX "CreditCheckRequest_dealershipId_id_key" ON "CreditCheckRequest"("dealershipId", "id");

-- AddForeignKey
ALTER TABLE "ClosingSettings" ADD CONSTRAINT "ClosingSettings_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProtectionProduct" ADD CONSTRAINT "ProtectionProduct_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_dealershipId_leadId_fkey" FOREIGN KEY ("dealershipId", "leadId") REFERENCES "Lead"("dealershipId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Deal" ADD CONSTRAINT "Deal_dealershipId_customerId_fkey" FOREIGN KEY ("dealershipId", "customerId") REFERENCES "Customer"("dealershipId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditCheckRequest" ADD CONSTRAINT "CreditCheckRequest_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditCheckRequest" ADD CONSTRAINT "CreditCheckRequest_dealershipId_leadId_fkey" FOREIGN KEY ("dealershipId", "leadId") REFERENCES "Lead"("dealershipId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CreditCheckRequest" ADD CONSTRAINT "CreditCheckRequest_dealershipId_customerId_fkey" FOREIGN KEY ("dealershipId", "customerId") REFERENCES "Customer"("dealershipId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
