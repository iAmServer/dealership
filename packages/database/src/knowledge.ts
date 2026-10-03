import type { IngestionStatus, PrismaClient } from './generated/prisma/client.js';

/** A source's status, counts and last index time, derived from its documents and any running crawl. */
export async function refreshSourceStatus(
  prisma: PrismaClient,
  dealershipId: string,
  sourceId: string,
): Promise<void> {
  const documents = await prisma.document.findMany({
    where: { dealershipId, knowledgeSourceId: sourceId },
    select: { status: true, chunkCount: true, lastIndexedAt: true },
  });
  const crawling = await prisma.crawlRun.count({
    where: { dealershipId, knowledgeSourceId: sourceId, status: 'RUNNING' },
  });
  const statuses = new Set(documents.map((document) => document.status));
  const failed = documents.filter((document) => document.status === 'FAILED').length;
  const status: IngestionStatus =
    crawling || statuses.has('PENDING') || statuses.has('PROCESSING')
      ? 'PROCESSING'
      : failed
        ? 'FAILED'
        : documents.length
          ? 'COMPLETED'
          : 'PENDING';
  const indexedTimes = documents.map((d) => d.lastIndexedAt?.getTime() ?? 0).filter(Boolean);
  await prisma.knowledgeSource.updateMany({
    where: { id: sourceId, dealershipId },
    data: {
      status,
      documentCount: documents.length,
      chunkCount: documents.reduce((sum, document) => sum + document.chunkCount, 0),
      errorMessage: failed ? `${failed} document(s) failed to index` : null,
      lastIndexedAt: indexedTimes.length ? new Date(Math.max(...indexedTimes)) : undefined,
    },
  });
}
