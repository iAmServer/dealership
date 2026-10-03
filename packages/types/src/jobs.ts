/** Payloads of BullMQ jobs shared by the API (producer) and the worker (consumer). */

/** Extract, clean and chunk a document, then queue embedding. */
export interface KnowledgeIndexingJob {
  dealershipId: string;
  documentId: string;
}

/** Embed a document's stored chunks and write them to the vector store. */
export interface EmbeddingGenerationJob {
  dealershipId: string;
  documentId: string;
}
