/** Payloads of BullMQ jobs shared by the API (producer) and the worker (consumer). */

/** Extract, clean and chunk a document, then queue embedding. */
export interface KnowledgeIndexingJob {
  dealershipId: string;
  documentId: string;
}

/** Crawl a WEBSITE source, store its pages and queue them for indexing. */
export interface WebsiteCrawlJob {
  dealershipId: string;
  sourceId: string;
  trigger: 'created' | 'manual' | 'scheduled';
}

/** Embed a document's stored chunks and write them to the vector store. */
export interface EmbeddingGenerationJob {
  dealershipId: string;
  documentId: string;
}
