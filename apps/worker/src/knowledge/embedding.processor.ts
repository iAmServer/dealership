import type { KnowledgeDocumentType, VectorDocument } from '@dealership/types';
import type { EmbeddingGenerationJob } from '@dealership/types';
import type { KnowledgeDeps } from './deps.js';
import { refreshSourceStatus } from '@dealership/database';

/**
 * Step 2 of ingestion: embed the stored chunks and replace the document's vectors
 * (SPEC §21 metadata). Old vectors are removed first, so a shorter new version
 * leaves no stale chunks behind.
 */
export async function embedDocument(
  deps: KnowledgeDeps,
  { dealershipId, documentId }: EmbeddingGenerationJob,
): Promise<number> {
  const document = await deps.prisma.document.findFirst({
    where: { id: documentId, dealershipId },
    include: {
      knowledgeSource: { select: { type: true } },
      chunks: { orderBy: { chunkIndex: 'asc' } },
    },
  });
  if (!document) return 0;

  const vectors: VectorDocument[] = document.chunks.map((chunk) => ({
    id: `${documentId}#${chunk.chunkIndex}`,
    text: chunk.content,
    metadata: {
      dealershipId,
      documentId,
      sourceId: document.knowledgeSourceId,
      documentType: document.knowledgeSource.type as KnowledgeDocumentType,
      title: document.title,
      url: document.url ?? undefined,
      chunkIndex: chunk.chunkIndex,
      language: chunk.language ?? document.language ?? undefined,
    },
  }));

  const store = deps.vectorStores(dealershipId);
  await store.deleteByDocument(documentId);
  if (vectors.length) await store.upsert(vectors);

  await deps.prisma.$executeRaw`
    UPDATE "DocumentChunk" SET "vectorId" = "documentId" || '#' || "chunkIndex"
    WHERE "dealershipId" = ${dealershipId} AND "documentId" = ${documentId}`;
  await deps.prisma.document.update({
    where: { id: documentId },
    data: { status: 'COMPLETED', errorMessage: null, lastIndexedAt: new Date() },
  });
  await refreshSourceStatus(deps.prisma, dealershipId, document.knowledgeSourceId);
  return vectors.length;
}

/** Records a failure the user can see; never includes stack traces or secrets. */
export async function markFailed(
  deps: Pick<KnowledgeDeps, 'prisma'>,
  job: EmbeddingGenerationJob,
  message: string,
): Promise<void> {
  const document = await deps.prisma.document.findFirst({
    where: { id: job.documentId, dealershipId: job.dealershipId },
  });
  if (!document) return;
  await deps.prisma.document.update({
    where: { id: job.documentId },
    data: { status: 'FAILED', errorMessage: message.slice(0, 500) },
  });
  await refreshSourceStatus(deps.prisma, job.dealershipId, document.knowledgeSourceId);
}
