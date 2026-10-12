-- CreateTable
CREATE TABLE "DealRules" (
    "dealershipId" TEXT NOT NULL,
    "rules" JSONB NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DealRules_pkey" PRIMARY KEY ("dealershipId")
);

-- AddForeignKey
ALTER TABLE "DealRules" ADD CONSTRAINT "DealRules_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

