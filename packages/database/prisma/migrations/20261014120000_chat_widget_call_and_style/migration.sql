-- CreateEnum
CREATE TYPE "WidgetMode" AS ENUM ('CHAT', 'CALL', 'ASK');

-- CreateEnum
CREATE TYPE "WidgetPosition" AS ENUM ('RIGHT', 'LEFT');

-- AlterTable
ALTER TABLE "ChatWidget" ADD COLUMN     "callNumber" TEXT,
ADD COLUMN     "color" TEXT NOT NULL DEFAULT '#b4142d',
ADD COLUMN     "mode" "WidgetMode" NOT NULL DEFAULT 'CHAT',
ADD COLUMN     "position" "WidgetPosition" NOT NULL DEFAULT 'RIGHT';

