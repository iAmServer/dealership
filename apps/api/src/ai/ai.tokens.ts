/** Records AIRuns and AgentEvents (SPEC §31). */
export const AI_RUN_RECORDER = Symbol('AI_RUN_RECORDER');

/** Runs the agents' tools (Stage 4.2): validated, tenant-scoped, recorded. */
export const TOOL_EXECUTOR = Symbol('TOOL_EXECUTOR');

/** LangGraph checkpointer for conversation state (Postgres; tests may use MemorySaver). */
export const CHECKPOINTER = Symbol('CHECKPOINTER');

/** The compiled orchestrator graph (Stage 4.3). */
export const ORCHESTRATOR = Symbol('ORCHESTRATOR');

/** Circuit breaker per model for the backup model (Stage 8.5). */
export const MODEL_BREAKER = Symbol('MODEL_BREAKER');

/** The Groq key and the models, from the environment (`AIConfig`, ADR-0010); tests replace it. */
export const AI_CONFIG = Symbol('AI_CONFIG');

/** Builds a chat model from its settings; tests replace it with a scripted model. */
export const CHAT_MODEL_FACTORY = Symbol('CHAT_MODEL_FACTORY');
