import type { AIRunDetail } from './analytics.js';

/** Where a learning signal was observed (Stage 13.1, ADR-0012). */
export type LearningSourceType = 'HUMAN' | 'CRM' | 'TOOL' | 'EVALUATION' | 'SYSTEM';

/** The controlled taxonomy every signal is filed under. */
export type LearningCategory =
  | 'KNOWLEDGE_RETRIEVAL'
  | 'GROUNDING'
  | 'TOOL_SELECTION'
  | 'TOOL_EXECUTION'
  | 'SALES_CONVERSATION'
  | 'LEAD_QUALIFICATION'
  | 'BOOKING_FOLLOW_UP'
  | 'HUMAN_HANDOFF';

export type LearningSeverity = 'NORMAL' | 'HIGH' | 'CRITICAL';
export type LearningSignalStatus = 'OBSERVED' | 'CONFIRMED' | 'DISMISSED';
export type FeedbackRating = 'HELPFUL' | 'NOT_HELPFUL';

export type OutcomeType =
  | 'LEAD_CREATED'
  | 'LEAD_QUALIFIED'
  | 'APPOINTMENT_SET'
  | 'LEAD_WON'
  | 'LEAD_LOST'
  | 'APPOINTMENT_COMPLETED'
  | 'APPOINTMENT_NO_SHOW'
  | 'APPOINTMENT_CANCELLED';

/** How an outcome was tied to its conversation: the tool call that created it, or only the customer. */
export type OutcomeLink = 'TOOL_CALL' | 'CUSTOMER';

/** A staff member's rating of one assistant reply. */
export interface MessageFeedback {
  rating: FeedbackRating;
  reasons: LearningCategory[];
  comment?: string;
  updatedAt: string;
}

export interface MessageFeedbackInput {
  rating: FeedbackRating;
  reasons?: LearningCategory[];
  comment?: string;
}

export interface ConversationOutcomeItem {
  id: string;
  type: OutcomeType;
  linkedBy: OutcomeLink;
  leadId?: string;
  appointmentId?: string;
  occurredAt: string;
}

export interface LearningSignalItem {
  id: string;
  sourceType: LearningSourceType;
  category: LearningCategory;
  signalType: string;
  severity: LearningSeverity;
  status: LearningSignalStatus;
  /** Observed facts only, with personal data redacted. Never a cause. */
  evidence: Record<string, unknown>;
  conversationId?: string;
  aiRunId?: string;
  messageId?: string;
  observedAt: string;
  reviewedAt?: string;
  reviewNote?: string;
}

/** Everything known about one assistant reply: how it was produced and how it turned out. */
export interface MessageTrace {
  messageId: string;
  conversationId: string;
  content: string;
  createdAt: string;
  /** Missing for replies written before runs were linked, or without a model (AI unavailable). */
  run?: AIRunDetail;
  /** Passages `searchKnowledge` returned during the run. */
  retrieved: {
    query?: string;
    title?: string;
    url?: string;
    score?: number;
    documentId?: string;
    chunkIndex?: number;
  }[];
  feedback: (MessageFeedback & { userId: string })[];
  outcomes: ConversationOutcomeItem[];
  signals: LearningSignalItem[];
}
