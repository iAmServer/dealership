import { DEMO_KNOWLEDGE_CONTENT } from '@dealership/database';
import { documentStorageKey } from '@dealership/integrations';
import type { EmbeddingGenerationJob } from '@dealership/types';
import type { KnowledgeDeps } from './deps.js';
import { embedDocument } from './embedding.processor.js';
import { indexDocument } from './indexing.processor.js';

export interface DemoSeedResult {
  indexed: number;
  unchanged: number;
}

const FILE_NAME = 'content.txt';

/**
 * Gives the seeded demo documents their fictional content and runs both ingestion
 * steps inline (no queue), so the demo assistant has policies to answer from.
 * Only touches demo dealerships; re-running skips content that has not changed.
 */
export async function seedDemoKnowledge(
  deps: Omit<KnowledgeDeps, 'enqueueEmbedding'>,
  onlyDealershipIds?: string[],
): Promise<DemoSeedResult> {
  const documents = await deps.prisma.document.findMany({
    where: {
      dealership: { isDemo: true },
      ...(onlyDealershipIds && { dealershipId: { in: onlyDealershipIds } }),
    },
    include: { knowledgeSource: { select: { type: true } } },
    orderBy: { id: 'asc' },
  });
  const result: DemoSeedResult = { indexed: 0, unchanged: 0 };

  for (const document of documents) {
    const key = document.id.slice(`${document.dealershipId}-doc-`.length);
    const content = document.id.startsWith(`${document.dealershipId}-doc-`)
      ? DEMO_KNOWLEDGE_CONTENT[key]
      : undefined;
    if (!content) continue;

    const storageKey = documentStorageKey(document.dealershipId, document.id, FILE_NAME);
    await deps.storage.put(storageKey, new TextEncoder().encode(content));
    await deps.prisma.document.update({
      where: { id: document.id },
      data: {
        storageKey,
        fileName: FILE_NAME,
        mimeType: 'text/plain',
        sizeBytes: Buffer.byteLength(content),
        // Website pages are stored as readable text, like crawled pages.
        format: document.knowledgeSource.type === 'WEBSITE' ? 'HTML' : 'TEXT',
      },
    });

    let embedding: EmbeddingGenerationJob | undefined;
    const outcome = await indexDocument(
      { ...deps, enqueueEmbedding: async (job) => void (embedding = job) },
      { dealershipId: document.dealershipId, documentId: document.id },
    );
    if (embedding) {
      await embedDocument({ ...deps, enqueueEmbedding: async () => {} }, embedding);
      result.indexed += 1;
    } else if (outcome === 'unchanged') {
      result.unchanged += 1;
    }
  }
  return result;
}
