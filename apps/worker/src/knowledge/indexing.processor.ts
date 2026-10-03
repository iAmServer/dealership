import {
  prepareDocument,
  UnsupportedDocumentError,
  type DetectedLanguage,
  type FileDocumentType,
} from '@dealership/ai';
import type { KnowledgeIndexingJob } from '@dealership/types';
import { PermanentIngestionError, type KnowledgeDeps } from './deps.js';
import { refreshSourceStatus, type DocumentFormat } from '@dealership/database';

const LOADER: Partial<Record<DocumentFormat, FileDocumentType>> = {
  PDF: 'PDF',
  DOCX: 'DOCX',
  TEXT: 'TEXT',
  FAQ: 'FAQ',
  // Crawled pages are stored as the page's readable text.
  HTML: 'TEXT',
};

const asLanguage = (value: string | null): DetectedLanguage | undefined =>
  value === 'en' || value === 'fr-CA' ? value : undefined;

/**
 * Step 1 of ingestion (SPEC §21): read the stored file, extract, clean, detect the
 * language and chunk it, save the chunks in PostgreSQL, then queue embedding.
 * Unchanged content (same hash, already indexed) is not re-embedded.
 */
export async function indexDocument(
  deps: KnowledgeDeps,
  { dealershipId, documentId }: KnowledgeIndexingJob,
): Promise<'queued' | 'unchanged' | 'missing'> {
  const document = await deps.prisma.document.findFirst({
    where: { id: documentId, dealershipId },
  });
  if (!document) return 'missing';
  const loader = document.format ? LOADER[document.format] : undefined;
  if (!document.storageKey || !loader)
    throw new PermanentIngestionError('This document has no file in a supported format');

  await deps.prisma.document.update({
    where: { id: documentId },
    data: { status: 'PROCESSING', errorMessage: null },
  });
  await refreshSourceStatus(deps.prisma, dealershipId, document.knowledgeSourceId);

  const prepared = await prepareDocument({
    type: loader,
    data: await deps.storage.get(document.storageKey),
    fileName: document.fileName ?? document.title,
    title: document.title,
    // A crawled page's declared language (<html lang>) is more reliable than detection.
    languageOverride:
      asLanguage(document.languageOverride) ??
      (document.format === 'HTML' ? asLanguage(document.language) : undefined),
  }).catch((error: unknown) => {
    throw error instanceof UnsupportedDocumentError
      ? new PermanentIngestionError(error.message)
      : error;
  });

  if (
    document.contentHash === prepared.contentHash &&
    document.lastIndexedAt &&
    document.chunkCount > 0
  ) {
    await deps.prisma.document.update({ where: { id: documentId }, data: { status: 'COMPLETED' } });
    await refreshSourceStatus(deps.prisma, dealershipId, document.knowledgeSourceId);
    return 'unchanged';
  }

  await deps.prisma.$transaction([
    deps.prisma.documentChunk.deleteMany({ where: { dealershipId, documentId } }),
    deps.prisma.documentChunk.createMany({
      data: prepared.chunks.map((chunk) => ({
        dealershipId,
        documentId,
        chunkIndex: chunk.index,
        content: chunk.text,
        tokenCount: chunk.tokenCount,
        language: chunk.language,
        page: chunk.page,
      })),
    }),
    deps.prisma.document.update({
      where: { id: documentId },
      data: {
        contentHash: prepared.contentHash,
        language: prepared.language ?? null,
        chunkCount: prepared.chunks.length,
      },
    }),
  ]);
  await deps.enqueueEmbedding({ dealershipId, documentId });
  return 'queued';
}
