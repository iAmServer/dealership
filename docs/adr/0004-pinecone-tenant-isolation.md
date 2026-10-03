# ADR-0004: Pinecone tenant isolation

- Status: Accepted
- Stage: 3.1

## Context

SPEC §21 says "a dealership must never retrieve another dealership's knowledge", and tenant filtering is
mandatory. Pinecone holds vectors only (no pgvector, SPEC §2); PostgreSQL remains the system of record for
documents and chunks.

## Decision

1. **`VectorStore` instances are bound to one dealership**, like `DealershipProvider` (ADR-0002). There is no
   method that takes a dealership ID, so a caller (or an LLM tool) can't ask for another dealership's knowledge.
2. **Two layers in Pinecone:**
   - each dealership gets its own **namespace**, `${PINECONE_NAMESPACE}:${dealershipId}` (default prefix
     `dealership`);
   - every query **also** filters on `dealershipId`, and results are checked again in code. A namespace bug
     alone can't leak data.
3. **Upserts are checked**: a chunk whose `metadata.dealershipId` isn't the bound dealership is rejected, and
   vector IDs must be `${documentId}#${chunkIndex}`.
4. **Deletion by ID prefix**: `deleteByDocument` lists `${documentId}#…` IDs, collecting all pages before
   deleting. Serverless indexes don't support delete-by-metadata, and deleting while paging skips IDs.
5. **Embeddings**: OpenAI `text-embedding-3-small` (multilingual, so French questions match English chunks).
   Changing the model requires re-indexing everything.
6. **Without keys** (local development and tests), `createVectorStoreFactory` returns an in-memory store with
   deterministic offline embeddings. These are lexical only, and the store is never meant for production.
7. One suite of contract tests runs against both the in-memory store and `PineconeVectorStore`, the latter over a
   fake index that implements namespaces, filters and paginated listing.

## Consequences

- Deleting a dealership's knowledge entirely is a namespace delete.
- We use `@pinecone-database/pinecone` (v9) directly. `@langchain/pinecone` pins SDK v5. LangChain still provides
  the embeddings and, in Stage 3.4, the retriever interface.
