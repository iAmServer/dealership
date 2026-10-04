-- AlterTable
ALTER TABLE "Dealership" ADD COLUMN     "adfLeadEmail" TEXT;

-- AlterTable
ALTER TABLE "Notification" ADD COLUMN     "attachments" JSONB,
ADD COLUMN     "internal" BOOLEAN NOT NULL DEFAULT false;

