import { createHash } from 'node:crypto';
import {
  chunkDocuments,
  DEFAULT_CHUNK_OPTIONS,
  type ChunkOptions,
} from '../chunking/chunk-documents.js';
import { detectLanguage, type DetectedLanguage } from '../language/detect-language.js';
import {
  loadDocument,
  UnsupportedDocumentError,
  type LoadInput,
} from '../loaders/load-document.js';
import { cleanText } from './clean-text.js';

export interface PreparedChunk {
  index: number;
  text: string;
  /** Rough estimate: 4 characters per token. */
  tokenCount: number;
  language?: DetectedLanguage;
  page?: number;
}

export interface PreparedDocument {
  title: string;
  language?: DetectedLanguage;
  /** SHA-256 of the cleaned text, to skip re-embedding unchanged documents. */
  contentHash: string;
  chunks: PreparedChunk[];
}

export interface PrepareInput extends LoadInput {
  title?: string;
  /** Set by an admin when detection is wrong or the document is mixed. */
  languageOverride?: DetectedLanguage;
  chunkOptions?: ChunkOptions;
}

function titleFrom(fileName: string): string {
  return (
    fileName
      .replace(/\.[^.]+$/, '')
      .replace(/[_-]+/g, ' ')
      .trim() || fileName
  );
}

/**
 * Document → loader → text extraction → cleaning → metadata → chunking (SPEC §21).
 * Embedding and the Pinecone upsert happen afterwards, in the ingestion worker.
 */
export async function prepareDocument(input: PrepareInput): Promise<PreparedDocument> {
  const pages = (await loadDocument(input)).map((page) => {
    page.pageContent = cleanText(page.pageContent);
    return page;
  });
  const fullText = pages.map((page) => page.pageContent).join('\n\n');
  if (!fullText.trim())
    throw new UnsupportedDocumentError('No text could be extracted from this document');

  const language = input.languageOverride ?? detectLanguage(fullText);
  const chunks = await chunkDocuments(pages, input.chunkOptions ?? DEFAULT_CHUNK_OPTIONS);
  return {
    title: input.title?.trim() || titleFrom(input.fileName),
    language,
    contentHash: createHash('sha256').update(fullText).digest('hex'),
    chunks: chunks.map((chunk, index) => ({
      index,
      text: chunk.pageContent,
      tokenCount: Math.ceil(chunk.pageContent.length / 4),
      // A chunk keeps the document's language unless it clearly reads as the other one.
      language: input.languageOverride ?? detectLanguage(chunk.pageContent) ?? language,
      page: typeof chunk.metadata.page === 'number' ? chunk.metadata.page : undefined,
    })),
  };
}
