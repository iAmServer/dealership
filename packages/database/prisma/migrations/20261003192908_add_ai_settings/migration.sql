-- AlterTable
ALTER TABLE "AIRun" ADD COLUMN     "promptVersion" TEXT;

-- CreateTable
CREATE TABLE "AISettings" (
    "dealershipId" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "temperature" DOUBLE PRECISION NOT NULL,
    "maxOutputTokens" INTEGER NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "AISettings_pkey" PRIMARY KEY ("dealershipId")
);

-- AddForeignKey
ALTER TABLE "AISettings" ADD CONSTRAINT "AISettings_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE CASCADE ON UPDATE CASCADE;

