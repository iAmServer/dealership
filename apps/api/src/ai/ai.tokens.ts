/** Records AIRuns and AgentEvents (SPEC §31). */
export const AI_RUN_RECORDER = Symbol('AI_RUN_RECORDER');

/** Runs the agents' tools (Stage 4.2): validated, tenant-scoped, recorded. */
export const TOOL_EXECUTOR = Symbol('TOOL_EXECUTOR');

/** LangGraph checkpointer for conversation state (Postgres; tests may use MemorySaver). */
export const CHECKPOINTER = Symbol('CHECKPOINTER');

/** The compiled orchestrator graph (Stage 4.3). */
export const ORCHESTRATOR = Symbol('ORCHESTRATOR');

/** Circuit breaker per dealership and provider for the backup model (Stage 8.5). */
export const MODEL_BREAKER = Symbol('MODEL_BREAKER');

/** Seals dealerships' own API keys (ADR-0008); null when no master key is configured. */
export const SECRET_BOX = Symbol('SECRET_BOX');

/** Checks a dealership's API key with a cheap call when it's saved (Stage 8.6). */
export const AI_KEY_VERIFIER = Symbol('AI_KEY_VERIFIER');

/** Builds a dealership's chat model from its settings; tests replace it with a scripted model. */
export const CHAT_MODEL_FACTORY = Symbol('CHAT_MODEL_FACTORY');
