/** Records AIRuns and AgentEvents (SPEC §31). */
export const AI_RUN_RECORDER = Symbol('AI_RUN_RECORDER');

/** Runs the agents' tools (Stage 4.2): validated, tenant-scoped, recorded. */
export const TOOL_EXECUTOR = Symbol('TOOL_EXECUTOR');
