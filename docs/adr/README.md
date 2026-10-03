# Architecture Decision Records

Planned ADRs. Each one is written in the stage that first needs the decision.

| #    | Decision                                                                                                                                                                                                                | Stage     |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| 0001 | Prisma/PostgreSQL is the system of record; Pinecone holds vectors only (no pgvector)                                                                                                                                    | 1.2       |
| 0002 | `DealershipProvider` instances are scoped to one `dealershipId` by a factory. The SPEC §9 method signatures stay tenant-free, and a provider can never be called for the wrong tenant                                   | 1.6       |
| 0003 | Tenant context comes only from the authenticated principal or conversation session, never from request input or LLM arguments                                                                                           | 1.5       |
| 0004 | Pinecone tenant isolation: mandatory `dealershipId` metadata filter, with or without one namespace per dealership                                                                                                       | 3.1       |
| 0005 | AI tools depend on a `ToolServices` port implemented by `apps/api`, so `packages/ai` never imports Nest or Prisma                                                                                                       | 4.2       |
| 0006 | Follow-up send decisions are rule-based. The LLM only drafts content                                                                                                                                                    | 9.2       |
| 0007 | Bilingual EN/fr-CA: locale stored on dealership, user, customer, and conversation; system prompts authored in English with an explicit output-language instruction; multilingual embeddings for cross-lingual retrieval | 1.1 / 4.1 |
