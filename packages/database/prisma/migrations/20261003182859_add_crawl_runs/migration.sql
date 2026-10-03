-- CreateEnum
CREATE TYPE "CrawlStatus" AS ENUM ('RUNNING', 'COMPLETED', 'FAILED');

-- CreateTable
CREATE TABLE "CrawlRun" (
    "dealershipId" TEXT NOT NULL,
    "id" TEXT NOT NULL,
    "knowledgeSourceId" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "status" "CrawlStatus" NOT NULL DEFAULT 'RUNNING',
    "pagesFetched" INTEGER NOT NULL DEFAULT 0,
    "pagesIndexed" INTEGER NOT NULL DEFAULT 0,
    "pagesUnchanged" INTEGER NOT NULL DEFAULT 0,
    "pagesSkipped" INTEGER NOT NULL DEFAULT 0,
    "pagesFailed" INTEGER NOT NULL DEFAULT 0,
    "pagesRemoved" INTEGER NOT NULL DEFAULT 0,
    "issues" JSONB,
    "errorMessage" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),

    CONSTRAINT "CrawlRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "CrawlRun_dealershipId_knowledgeSourceId_startedAt_idx" ON "CrawlRun"("dealershipId", "knowledgeSourceId", "startedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Document_dealershipId_knowledgeSourceId_url_key" ON "Document"("dealershipId", "knowledgeSourceId", "url");

-- AddForeignKey
ALTER TABLE "CrawlRun" ADD CONSTRAINT "CrawlRun_dealershipId_fkey" FOREIGN KEY ("dealershipId") REFERENCES "Dealership"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CrawlRun" ADD CONSTRAINT "CrawlRun_dealershipId_knowledgeSourceId_fkey" FOREIGN KEY ("dealershipId", "knowledgeSourceId") REFERENCES "KnowledgeSource"("dealershipId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

