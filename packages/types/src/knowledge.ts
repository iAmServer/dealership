/** Knowledge source types (SPEC §22). */
export type KnowledgeDocumentType =
  'WEBSITE' | 'PDF' | 'DOCX' | 'TEXT' | 'FAQ' | 'INTERNAL_DOCUMENT';

/** Metadata stored with every vector (SPEC §21). `dealershipId` is mandatory and always filtered on. */
export interface VectorMetadata {
  dealershipId: string;
  documentId: string;
  sourceId: string;
  documentType: KnowledgeDocumentType;
  title: string;
  url?: string;
  chunkIndex: number;
  /** 'en' | 'fr-CA' (SPEC §46). */
  language?: string;
}

/** One chunk to index. Its id must be `${documentId}#${chunkIndex}`. */
export interface VectorDocument {
  id: string;
  text: string;
  metadata: VectorMetadata;
}

export interface VectorSearchOptions {
  /** Default 5, maximum 20. */
  topK?: number;
  documentTypes?: KnowledgeDocumentType[];
  languages?: string[];
  /** Drop matches scoring below this (0–1 for cosine similarity). */
  minScore?: number;
}

/** A chunk returned by knowledge search, with its similarity score. */
export interface RetrievedDocument {
  id: string;
  text: string;
  score: number;
  metadata: VectorMetadata;
}
