# ADR-0010: Groq only, models set by the platform

- Status: Accepted
- Supersedes: the AI settings of Stages 4.1, 8.4–8.6 (per-dealership provider, model, per-agent models,
  backup model and API keys) and the AI-key part of ADR-0008

## Context

Each dealership could pick an LLM provider (OpenAI, Anthropic, Groq, Google, Mistral) and model in
_Settings → AI assistant_, give each agent its own model, choose a backup model, and store its own provider
keys. In practice the platform runs Groq only, and the choice of models is an operating decision, not a
dealership's. Five providers meant five SDKs, model quirks (adaptive thinking, forced tool choice), key
storage and verification, and settings screens nobody needed.

## Decision

- **Groq is the only chat provider.** `createChatModel` builds a `ChatGroq`. Voice calls use Groq Whisper
  and Orpheus only (ADR-0009): in French the browser reads the reply.
- **The environment sets the models, for every dealership.** `aiConfigFromEnv` (`@dealership/config/node`)
  reads them into an `AIConfig` (`{ apiKey, models }`), shared by the API (`AI_CONFIG`) and the worker:
  - `GROQ_API_KEY`: without it the assistant can't answer and conversations go to staff.
  - `AI_MODEL`: every agent's model in `single` mode, and the default in `multi` mode.
  - `AI_MODEL_MODE`: `single` (default) or `multi`. In `multi` mode an agent uses its
    `AI_MODEL_ORCHESTRATOR`, `AI_MODEL_SALES`, `AI_MODEL_SERVICE`, `AI_MODEL_RECEPTION` or
    `AI_MODEL_FOLLOW_UP` when set.
  - `AI_BACKUP_MODEL` (optional), `AI_TEMPERATURE`, `AI_MAX_OUTPUT_TOKENS`.
  - Models must be in `AI_MODEL_CATALOG` (`@dealership/config`); a typo fails at start-up.
- **Removed:** `/ai/settings`, `/ai/keys`, the `AISettings` and `DealershipAIKey` tables, the
  `AIKeyStatus` enum, `ALLOW_PLATFORM_AI_KEYS`, the other providers' keys, the settings forms, and the
  per-provider usage table on AI Activity.

## Consequences

- Changing a model is a deploy (an environment change and a restart), not a settings change.
- Every dealership runs the same models; usage isn't billed per dealership key.
- `SECRETS_MASTER_KEYS` stays, for integration credentials (ADR-0008).
- Stored dealership AI keys are dropped with their table by the migration.
- Embeddings are unchanged: OpenAI or Pinecone (`EMBEDDINGS_PROVIDER`).
