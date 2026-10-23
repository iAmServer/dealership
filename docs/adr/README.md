# Architecture Decision Records

Planned ADRs. Each one is written in the stage that first needs the decision.

| #                                                 | Decision                                                                                                                                                                                     | Stage |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| [0001](0001-database-and-tenant-integrity.md)     | PostgreSQL/Prisma is the system of record (Pinecone holds vectors only, no pgvector); tenant integrity is enforced with composite foreign keys                                               | 1.2   |
| [0002](0002-dealership-provider-per-tenant.md)    | `DealershipProvider` instances are bound to one dealership by a factory; a Keyloop dealership never falls back to mock data                                                                  | 1.6   |
| [0003](0003-tenant-context-and-rbac.md)           | Tenant context comes only from the authenticated principal; SUPER_ADMIN chooses a dealership explicitly with `X-Dealership-Id`; routes are guarded by permissions                            | 1.5   |
| [0004](0004-pinecone-tenant-isolation.md)         | Vector stores are bound to one dealership; Pinecone uses a namespace per dealership **and** a `dealershipId` filter; deletion by ID prefix                                                   | 3.1   |
| [0005](0005-ai-tools-port.md)                     | AI tools depend on a `ToolServices` port implemented by `apps/api`, so `packages/ai` never imports Nest or Prisma; tenant comes from `ToolContext`, never tool input                         | 4.2   |
| [0008](0008-secrets-at-rest.md)                   | Dealership secrets (AI keys, later integration credentials) use AES-256-GCM envelope encryption bound to dealership and provider, with a key id per record for rotation; never readable back | 8.6   |
| [0006](0006-follow-up-rules-decide.md)            | Follow-up send decisions are rule-based. The LLM only drafts content                                                                                                                         | 9.2   |
| [0007](0007-conversation-language-and-prompts.md) | The conversation language is detected and followed in agent state; prompts are authored in English with an explicit reply-language instruction, and are versioned and immutable              | 4.1   |
| [0009](0009-voice-calls-in-the-widget.md)         | Widget voice calls: speech-to-text, the same agent turn, then text-to-speech per sentence, over a WebSocket; the browser detects turns and reads replies no configured voice speaks          | 12.1  |
| [0010](0010-groq-only-system-models.md)           | Groq is the only chat provider; the platform sets the models (single or multi model, backup) in the environment for every dealership, with no per-dealership AI settings or keys             | —     |
