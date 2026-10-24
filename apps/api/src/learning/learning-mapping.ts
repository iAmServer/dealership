import type {
  ConversationOutcome,
  LearningSignal,
  MessageFeedback as MessageFeedbackRow,
} from '@dealership/database';
import type {
  ConversationOutcomeItem,
  LearningSignalItem,
  MessageFeedback,
} from '@dealership/types';

export const toFeedback = (row: MessageFeedbackRow): MessageFeedback => ({
  rating: row.rating,
  reasons: row.reasons,
  comment: row.comment ?? undefined,
  updatedAt: row.updatedAt.toISOString(),
});

export const toOutcome = (row: ConversationOutcome): ConversationOutcomeItem => ({
  id: row.id,
  type: row.type,
  linkedBy: row.linkedBy,
  leadId: row.leadId ?? undefined,
  appointmentId: row.appointmentId ?? undefined,
  occurredAt: row.occurredAt.toISOString(),
});

export const toSignal = (row: LearningSignal): LearningSignalItem => ({
  id: row.id,
  sourceType: row.sourceType,
  category: row.category,
  signalType: row.signalType,
  severity: row.severity,
  status: row.status,
  evidence: row.evidence as Record<string, unknown>,
  conversationId: row.conversationId ?? undefined,
  aiRunId: row.aiRunId ?? undefined,
  messageId: row.messageId ?? undefined,
  observedAt: row.observedAt.toISOString(),
  reviewedAt: row.reviewedAt?.toISOString(),
  reviewNote: row.reviewNote ?? undefined,
});
