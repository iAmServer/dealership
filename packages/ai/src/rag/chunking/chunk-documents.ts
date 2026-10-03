import type { Document } from '@langchain/core/documents';
import { RecursiveCharacterTextSplitter } from '@langchain/textsplitters';

export interface ChunkOptions {
  /** Characters per chunk. ~1,000 characters ≈ 250 tokens. */
  chunkSize: number;
  chunkOverlap: number;
}

export const DEFAULT_CHUNK_OPTIONS: ChunkOptions = { chunkSize: 1000, chunkOverlap: 150 };

/**
 * Splits on paragraphs, then lines, then sentences, then words. FAQ answers
 * (`faqIndex` metadata) are kept whole unless they are longer than a chunk.
 */
export async function chunkDocuments(
  documents: Document[],
  options = DEFAULT_CHUNK_OPTIONS,
): Promise<Document[]> {
  const splitter = new RecursiveCharacterTextSplitter({
    ...options,
    separators: ['\n\n', '\n', '. ', '? ', '! ', '; ', ', ', ' ', ''],
  });
  const chunks: Document[] = [];
  for (const document of documents) {
    const keepWhole =
      document.metadata.faqIndex !== undefined && document.pageContent.length <= options.chunkSize;
    chunks.push(...(keepWhole ? [document] : await splitter.splitDocuments([document])));
  }
  return chunks.filter((chunk) => chunk.pageContent.trim().length > 0);
}
