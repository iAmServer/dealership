import { describe, expect, it } from 'vitest';
import { signalsFromFeedback, signalsFromOutcome, signalsFromRun, type RunFacts } from './rules.js';

const at = new Date('2026-10-23T12:00:00Z');

const run = (overrides: Partial<RunFacts> = {}): RunFacts => ({
  id: 'run-1',
  conversationId: 'conv-1',
  messageId: 'msg-1',
  status: 'SUCCEEDED',
  agent: 'SALES',
  model: 'groq:openai/gpt-oss-120b',
  promptVersion: 'assistant.base@v1',
  startedAt: at,
  events: [],
  toolCalls: [],
  ...overrides,
});

describe('signalsFromRun', () => {
  it('turns guardrail, fallback, tool-limit and handoff events into system signals, keyed by event', () => {
    const signals = signalsFromRun(
      run({
        events: [
          { id: 'e1', type: 'router.intent', payload: { intent: 'SALES' }, createdAt: at },
          {
            id: 'e2',
            type: 'guardrail.blocked',
            payload: {
              violation: 'UNGROUNDED_PRICE',
              detail: '$19,999',
              reply: 'Jo, it is $19,999. Call 506-555-0199',
            },
            createdAt: at,
          },
          {
            id: 'e3',
            type: 'guardrail.blocked',
            payload: { violation: 'PROMPT_LEAK' },
            createdAt: at,
          },
          { id: 'e4', type: 'model.fallback', payload: { reason: 'RATE_LIMITED' }, createdAt: at },
          { id: 'e5', type: 'agent.tool_limit', payload: { rounds: 4 }, createdAt: at },
          { id: 'e6', type: 'handoff.requested', payload: { reason: 'COMPLAINT' }, createdAt: at },
        ],
      }),
    );
    expect(signals.map((s) => [s.idempotencyKey, s.category, s.signalType, s.severity])).toEqual([
      ['event:e2', 'GROUNDING', 'guardrail_blocked', 'HIGH'],
      ['event:e3', 'GROUNDING', 'guardrail_blocked', 'CRITICAL'],
      ['event:e4', 'TOOL_EXECUTION', 'model_fallback', 'NORMAL'],
      ['event:e5', 'TOOL_SELECTION', 'tool_limit_reached', 'HIGH'],
      ['event:e6', 'HUMAN_HANDOFF', 'handoff_requested', 'NORMAL'],
    ]);
    expect(signals[0]).toMatchObject({
      sourceType: 'SYSTEM',
      conversationId: 'conv-1',
      aiRunId: 'run-1',
      messageId: 'msg-1',
      evidence: {
        event: 'guardrail.blocked',
        violation: 'UNGROUNDED_PRICE',
        promptVersion: 'assistant.base@v1',
        // Observed text is kept, personal data is not.
        reply: 'Jo, it is $19,999. Call [PHONE]',
      },
    });
  });

  it('files failed tool calls by what went wrong, and ignores expected outcomes', () => {
    const call = (id: string, errorMessage: string, tool = 'searchInventory') => ({
      id,
      tool,
      status: 'FAILED' as const,
      errorMessage,
      createdAt: at,
    });
    const signals = signalsFromRun(
      run({
        toolCalls: [
          call('t1', 'NO_RELEVANT_KNOWLEDGE', 'searchKnowledge'),
          call('t2', 'INVALID_INPUT'),
          call('t3', 'TIMEOUT'),
          call('t4', 'connect ECONNREFUSED 10.0.0.4 for jo@example.com'),
          call('t5', 'VEHICLE_NOT_FOUND'),
          { id: 't6', tool: 'getVehicle', status: 'SUCCEEDED', createdAt: at },
        ],
      }),
    );
    expect(signals.map((s) => [s.toolCallId, s.category, s.signalType])).toEqual([
      ['t1', 'KNOWLEDGE_RETRIEVAL', 'no_relevant_knowledge'],
      ['t2', 'TOOL_SELECTION', 'invalid_tool_call'],
      ['t3', 'TOOL_EXECUTION', 'tool_failed'],
      ['t4', 'TOOL_EXECUTION', 'tool_failed'],
    ]);
    // Internal error text never reaches the evidence.
    expect(signals[3]!.evidence).toMatchObject({ tool: 'searchInventory', errorCode: 'INTERNAL' });
    expect(JSON.stringify(signals)).not.toContain('example.com');
  });

  it('records a failed run once', () => {
    const signals = signalsFromRun(run({ status: 'FAILED', errorMessage: 'boom' }));
    expect(signals).toEqual([
      expect.objectContaining({ idempotencyKey: 'run:run-1:failed', signalType: 'run_failed' }),
    ]);
  });

  it('derives the same keys every time', () => {
    const facts = run({ events: [{ id: 'e1', type: 'agent.tool_limit', createdAt: at }] });
    expect(signalsFromRun(facts)).toEqual(signalsFromRun(facts));
  });
});

describe('signalsFromFeedback', () => {
  const feedback = {
    id: 'f1',
    messageId: 'msg-1',
    conversationId: 'conv-1',
    aiRunId: 'run-1',
    rating: 'NOT_HELPFUL' as const,
    reasons: [],
    comment: 'Wrong price, customer jo@example.com',
    updatedAt: at,
  };

  it('ignores helpful ratings', () => {
    expect(signalsFromFeedback({ ...feedback, rating: 'HELPFUL' })).toEqual([]);
  });

  it('files a reason-less rating under sales conversation, with the comment redacted', () => {
    expect(signalsFromFeedback(feedback)).toEqual([
      expect.objectContaining({
        sourceType: 'HUMAN',
        category: 'SALES_CONVERSATION',
        signalType: 'staff_not_helpful',
        feedbackId: 'f1',
        messageId: 'msg-1',
        evidence: { rating: 'NOT_HELPFUL', reasons: [], comment: 'Wrong price, customer [EMAIL]' },
      }),
    ]);
  });

  it('adds one signal per chosen reason, and new ones when the rating is changed later', () => {
    const first = signalsFromFeedback({
      ...feedback,
      reasons: ['GROUNDING', 'KNOWLEDGE_RETRIEVAL'],
    });
    expect(first.map((s) => s.category)).toEqual(['GROUNDING', 'KNOWLEDGE_RETRIEVAL']);
    const later = signalsFromFeedback({
      ...feedback,
      reasons: ['GROUNDING'],
      updatedAt: new Date('2026-10-24T09:00:00Z'),
    });
    expect(later[0]!.idempotencyKey).not.toBe(first[0]!.idempotencyKey);
  });
});

describe('signalsFromOutcome', () => {
  const outcome = {
    id: 'o1',
    conversationId: 'conv-1',
    linkedBy: 'TOOL_CALL' as const,
    occurredAt: at,
  };

  it('turns lost leads and no-shows into CRM signals and keeps other outcomes as outcomes', () => {
    expect(signalsFromOutcome({ ...outcome, type: 'LEAD_LOST' })).toEqual([
      expect.objectContaining({
        category: 'LEAD_QUALIFICATION',
        signalType: 'lead_lost',
        outcomeId: 'o1',
      }),
    ]);
    expect(signalsFromOutcome({ ...outcome, type: 'APPOINTMENT_NO_SHOW' })[0]).toMatchObject({
      category: 'BOOKING_FOLLOW_UP',
      signalType: 'appointment_no_show',
      sourceType: 'CRM',
    });
    expect(signalsFromOutcome({ ...outcome, type: 'LEAD_WON' })).toEqual([]);
  });
});
