import {
  LEARNING_SIGNAL_TYPES,
  redactPersonalData,
  redactSecrets,
  type LearningSignalType,
} from '@dealership/config';
import type {
  FeedbackRating,
  LearningCategory,
  LearningSeverity,
  LearningSourceType,
  OutcomeType,
} from '@dealership/types';

/**
 * A learning signal ready to store (Stage 13.1, ADR-0012). It holds what was observed, never a
 * cause, and its key is derived from the row it came from, so deriving it again changes nothing.
 */
export interface SignalDraft {
  idempotencyKey: string;
  sourceType: LearningSourceType;
  category: LearningCategory;
  signalType: string;
  severity: LearningSeverity;
  evidence: Record<string, unknown>;
  conversationId?: string;
  aiRunId?: string;
  messageId?: string;
  toolCallId?: string;
  feedbackId?: string;
  outcomeId?: string;
  observedAt: Date;
}

/** A finished run with what it recorded. */
export interface RunFacts {
  id: string;
  conversationId?: string;
  /** The assistant reply it wrote, when linked. */
  messageId?: string;
  status: 'RUNNING' | 'SUCCEEDED' | 'FAILED';
  agent: string;
  model: string;
  promptVersion?: string;
  startedAt: Date;
  errorMessage?: string;
  events: { id: string; type: string; payload?: unknown; createdAt: Date }[];
  toolCalls: {
    id: string;
    tool: string;
    status: 'SUCCEEDED' | 'FAILED';
    errorMessage?: string;
    createdAt: Date;
  }[];
}

export interface FeedbackFacts {
  id: string;
  messageId: string;
  conversationId: string;
  aiRunId?: string;
  rating: FeedbackRating;
  reasons: LearningCategory[];
  comment?: string;
  updatedAt: Date;
}

export interface OutcomeFacts {
  id: string;
  conversationId: string;
  type: OutcomeType;
  linkedBy: 'TOOL_CALL' | 'CUSTOMER';
  occurredAt: Date;
}

/** Codes the executor gives a call the model got wrong (not the tool's fault). */
const MISUSE_CODES = new Set(['INVALID_INPUT', 'UNKNOWN_TOOL', 'FORBIDDEN_ARGUMENT']);
const FAILURE_CODES = new Set(['TIMEOUT', 'UNAVAILABLE', 'INTERNAL']);
/** An expected outcome a tool reports (`VEHICLE_NOT_FOUND`, `SLOT_TAKEN`): not a signal. */
const isCode = (message: string) => /^[A-Z][A-Z0-9_]*$/.test(message);

const clean = (value: unknown) =>
  (redactPersonalData(redactSecrets(value ?? {})) ?? {}) as Record<string, unknown>;

function draft<C extends LearningCategory>(
  category: C,
  signalType: LearningSignalType<C>,
  fields: Omit<SignalDraft, 'category' | 'signalType' | 'evidence'> & { evidence: unknown },
): SignalDraft {
  // The taxonomy is closed: a rule can't invent a type (checked at compile time too).
  if (!(LEARNING_SIGNAL_TYPES[category] as readonly string[]).includes(signalType))
    throw new Error(`Unknown signal type ${category}/${signalType}`);
  return { ...fields, category, signalType, evidence: clean(fields.evidence) };
}

const object = (payload: unknown): Record<string, unknown> =>
  payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};

/** Signals from a run's events, tool calls and status. */
export function signalsFromRun(run: RunFacts): SignalDraft[] {
  const links = {
    conversationId: run.conversationId,
    aiRunId: run.id,
    messageId: run.messageId,
  };
  const context = { agent: run.agent, model: run.model, promptVersion: run.promptVersion };
  const signals: SignalDraft[] = [];
  for (const event of run.events) {
    const payload = object(event.payload);
    const base = {
      ...links,
      sourceType: 'SYSTEM' as const,
      idempotencyKey: `event:${event.id}`,
      observedAt: event.createdAt,
      evidence: { event: event.type, ...context, ...payload },
    };
    switch (event.type) {
      case 'guardrail.blocked':
        signals.push(
          draft('GROUNDING', 'guardrail_blocked', {
            ...base,
            severity: payload.violation === 'PROMPT_LEAK' ? 'CRITICAL' : 'HIGH',
          }),
        );
        break;
      case 'guardrail.corrected':
        signals.push(draft('GROUNDING', 'guardrail_corrected', { ...base, severity: 'NORMAL' }));
        break;
      case 'model.fallback':
        signals.push(draft('TOOL_EXECUTION', 'model_fallback', { ...base, severity: 'NORMAL' }));
        break;
      case 'agent.tool_limit':
        signals.push(draft('TOOL_SELECTION', 'tool_limit_reached', { ...base, severity: 'HIGH' }));
        break;
      case 'handoff.requested':
        signals.push(draft('HUMAN_HANDOFF', 'handoff_requested', { ...base, severity: 'NORMAL' }));
        break;
    }
  }
  for (const call of run.toolCalls) {
    if (call.status !== 'FAILED') continue;
    const code = call.errorMessage && isCode(call.errorMessage) ? call.errorMessage : 'INTERNAL';
    const base = {
      ...links,
      toolCallId: call.id,
      sourceType: 'TOOL' as const,
      idempotencyKey: `tool:${call.id}`,
      observedAt: call.createdAt,
      severity: 'NORMAL' as const,
      // The code only: an internal error message can carry anything.
      evidence: { tool: call.tool, errorCode: code, ...context },
    };
    if (code === 'NO_RELEVANT_KNOWLEDGE')
      signals.push(draft('KNOWLEDGE_RETRIEVAL', 'no_relevant_knowledge', base));
    else if (MISUSE_CODES.has(code))
      signals.push(draft('TOOL_SELECTION', 'invalid_tool_call', base));
    else if (FAILURE_CODES.has(code)) signals.push(draft('TOOL_EXECUTION', 'tool_failed', base));
  }
  if (run.status === 'FAILED')
    signals.push(
      draft('TOOL_EXECUTION', 'run_failed', {
        ...links,
        sourceType: 'SYSTEM',
        idempotencyKey: `run:${run.id}:failed`,
        observedAt: run.startedAt,
        severity: 'HIGH',
        evidence: { ...context, failed: true },
      }),
    );
  return signals;
}

/**
 * A "not helpful" rating becomes one signal per reason the staff member chose (or one sales
 * conversation signal without a reason). Changing the rating later adds new signals under new
 * keys; the earlier ones stay as they were observed.
 */
export function signalsFromFeedback(feedback: FeedbackFacts): SignalDraft[] {
  if (feedback.rating !== 'NOT_HELPFUL') return [];
  const categories: LearningCategory[] = feedback.reasons.length
    ? [...new Set(feedback.reasons)]
    : ['SALES_CONVERSATION'];
  const version = feedback.updatedAt.toISOString();
  return categories.map((category) =>
    draft(category, 'staff_not_helpful', {
      sourceType: 'HUMAN',
      idempotencyKey: `feedback:${feedback.id}:${category}:${version}`,
      conversationId: feedback.conversationId,
      aiRunId: feedback.aiRunId,
      messageId: feedback.messageId,
      feedbackId: feedback.id,
      observedAt: feedback.updatedAt,
      severity: 'NORMAL',
      evidence: { rating: feedback.rating, reasons: feedback.reasons, comment: feedback.comment },
    }),
  );
}

/** Lost leads and no-shows are signals; other outcomes are kept as outcomes only. */
export function signalsFromOutcome(outcome: OutcomeFacts): SignalDraft[] {
  const base = {
    sourceType: 'CRM' as const,
    idempotencyKey: `outcome:${outcome.id}`,
    conversationId: outcome.conversationId,
    outcomeId: outcome.id,
    observedAt: outcome.occurredAt,
    severity: 'NORMAL' as const,
    evidence: { outcome: outcome.type, linkedBy: outcome.linkedBy },
  };
  if (outcome.type === 'LEAD_LOST') return [draft('LEAD_QUALIFICATION', 'lead_lost', base)];
  if (outcome.type === 'APPOINTMENT_NO_SHOW')
    return [draft('BOOKING_FOLLOW_UP', 'appointment_no_show', base)];
  return [];
}
