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

export type IngestionStatus = 'PENDING' | 'PROCESSING' | 'COMPLETED' | 'FAILED';

export type DocumentFormat = 'PDF' | 'DOCX' | 'TEXT' | 'FAQ' | 'HTML';

export interface KnowledgeSourceSummary {
  id: string;
  type: KnowledgeDocumentType;
  name: string;
  url?: string;
  status: IngestionStatus;
  documentCount: number;
  chunkCount: number;
  lastIndexedAt?: string;
  errorMessage?: string;
  createdAt: string;
}

export interface KnowledgeDocumentSummary {
  id: string;
  sourceId: string;
  title: string;
  url?: string;
  format?: DocumentFormat;
  fileName?: string;
  sizeBytes?: number;
  /** Detected, or the admin's override. */
  language?: string;
  languageOverride?: string;
  translationOfId?: string;
  status: IngestionStatus;
  chunkCount: number;
  lastIndexedAt?: string;
  errorMessage?: string;
  createdAt: string;
}

export interface KnowledgeSourceDetail extends KnowledgeSourceSummary {
  documents: KnowledgeDocumentSummary[];
}

export interface CreateKnowledgeSourceRequest {
  /** Website sources are added in Stage 3.3. */
  type: Exclude<KnowledgeDocumentType, 'WEBSITE'>;
  name: string;
}

/** `null` clears the override or the translation link. Changing these re-indexes the document. */
export interface UpdateKnowledgeDocumentRequest {
  title?: string;
  languageOverride?: 'en' | 'fr-CA' | null;
  translationOfId?: string | null;
}
