import type { LearningCategory } from '@dealership/types';

/** The learning taxonomy (Stage 13.1). Phase 4 counts patterns within these. */
export const LEARNING_CATEGORIES = [
  'KNOWLEDGE_RETRIEVAL',
  'GROUNDING',
  'TOOL_SELECTION',
  'TOOL_EXECUTION',
  'SALES_CONVERSATION',
  'LEAD_QUALIFICATION',
  'BOOKING_FOLLOW_UP',
  'HUMAN_HANDOFF',
] as const satisfies readonly LearningCategory[];

/** The signal types each category may hold; rules write nothing else. */
export const LEARNING_SIGNAL_TYPES = {
  KNOWLEDGE_RETRIEVAL: ['no_relevant_knowledge', 'staff_not_helpful'],
  GROUNDING: ['guardrail_blocked', 'guardrail_corrected', 'staff_not_helpful'],
  TOOL_SELECTION: ['tool_limit_reached', 'invalid_tool_call', 'staff_not_helpful'],
  TOOL_EXECUTION: ['tool_failed', 'run_failed', 'model_fallback', 'staff_not_helpful'],
  SALES_CONVERSATION: ['staff_not_helpful'],
  LEAD_QUALIFICATION: ['lead_lost', 'staff_not_helpful'],
  BOOKING_FOLLOW_UP: ['appointment_no_show', 'staff_not_helpful'],
  HUMAN_HANDOFF: ['handoff_requested', 'staff_not_helpful'],
} as const satisfies Record<LearningCategory, readonly string[]>;

export type LearningSignalType<C extends LearningCategory = LearningCategory> =
  (typeof LEARNING_SIGNAL_TYPES)[C][number];

/** Each scan re-reads this much history; unique keys make the overlap harmless. */
export const LEARNING_SCAN_WINDOW_HOURS = 48;

/** Longest staff comment kept on feedback. */
export const MAX_FEEDBACK_COMMENT = 1000;
