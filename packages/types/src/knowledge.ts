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

/** Crawl settings of a WEBSITE source (SPEC §23). Omitted fields take defaults. */
export interface WebsiteSourceConfig {
  /** Hosts the crawler may visit; each also allows its subdomains. Default: the site's own domain. */
  allowedDomains: string[];
  /** Where crawling starts. Default: the source URL. Add the French home page if it isn't linked. */
  startUrls: string[];
  /** Link hops from a start URL (0–10, default 3). */
  maxDepth: number;
  /** Pages fetched per crawl (1–1000, default 200). */
  maxPages: number;
  /** Re-crawl every N hours (6–720), or 0 for manual only. Default 168 (weekly). */
  recrawlIntervalHours: number;
}

export type CrawlTrigger = 'created' | 'manual' | 'scheduled';
export type CrawlStatus = 'RUNNING' | 'COMPLETED' | 'FAILED';

/** A page the crawler skipped or could not load. */
export interface CrawlIssue {
  url: string;
  reason: string;
}

export interface CrawlRunSummary {
  id: string;
  trigger: CrawlTrigger;
  status: CrawlStatus;
  pagesFetched: number;
  pagesIndexed: number;
  pagesUnchanged: number;
  pagesSkipped: number;
  pagesFailed: number;
  pagesRemoved: number;
  issues: CrawlIssue[];
  errorMessage?: string;
  startedAt: string;
  finishedAt?: string;
}

export interface KnowledgeSourceDetail extends KnowledgeSourceSummary {
  documents: KnowledgeDocumentSummary[];
  /** WEBSITE sources only. */
  config?: WebsiteSourceConfig;
  /** WEBSITE sources only: the latest crawls, newest first. */
  crawls?: CrawlRunSummary[];
}

export type CreateKnowledgeSourceRequest =
  | { type: Exclude<KnowledgeDocumentType, 'WEBSITE'>; name: string }
  | { type: 'WEBSITE'; name: string; url: string; config?: Partial<WebsiteSourceConfig> };

export interface UpdateKnowledgeSourceRequest {
  name?: string;
  /** WEBSITE sources only; replaces the given settings. */
  config?: Partial<WebsiteSourceConfig>;
}

/** `null` clears the override or the translation link. Changing these re-indexes the document. */
export interface UpdateKnowledgeDocumentRequest {
  title?: string;
  languageOverride?: 'en' | 'fr-CA' | null;
  translationOfId?: string | null;
}

/** Internal knowledge search, for checking what the agents would retrieve (SPEC §25). */
export interface KnowledgeSearchRequest {
  query: string;
  /** Default 5, maximum 20. */
  topK?: number;
  documentTypes?: KnowledgeDocumentType[];
  /** Omit to search across languages, as the agents do. */
  languages?: ('en' | 'fr-CA')[];
  minScore?: number;
}

export interface KnowledgeSearchResponse {
  results: RetrievedDocument[];
}
