-- AlterTable
ALTER TABLE "AISettings" ADD COLUMN     "backupModel" TEXT,
ADD COLUMN     "backupProvider" TEXT;

-- AlterTable
ALTER TABLE "DailyMetric" ADD COLUMN     "modelFallbacks" INTEGER NOT NULL DEFAULT 0;
