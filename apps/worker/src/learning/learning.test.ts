import { createPrismaClient } from '@dealership/database';
import { addHours, subHours, subMinutes } from 'date-fns';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scanDealership } from './scan.processor.js';

const prisma = createPrismaClient(process.env.DATABASE_URL!);
const id = `test-learning-${randomUUID().slice(0, 8)}`;
const now = new Date();
const ids: Record<string, string> = {};

beforeAll(async () => {
  await prisma.dealership.create({ data: { id, name: id, slug: id, isDemo: true } });
  const user = await prisma.user.create({
    data: {
      dealershipId: id,
      email: `${id}@example.com`,
      passwordHash: 'x',
      firstName: 'Sam',
      lastName: 'Staff',
      role: 'SALES_MANAGER',
    },
  });
  const customer = await prisma.customer.create({
    data: { dealershipId: id, firstName: 'Jo', lastName: 'Smith', email: `jo-${id}@example.com` },
  });
  // The conversation where the assistant created the lead, and a later one with the same customer.
  const first = await prisma.conversation.create({
    data: {
      dealershipId: id,
      channel: 'WEB_CHAT',
      customerId: customer.id,
      createdAt: subHours(now, 5),
    },
  });
  const later = await prisma.conversation.create({
    data: {
      dealershipId: id,
      channel: 'WEB_CHAT',
      customerId: customer.id,
      createdAt: subHours(now, 1),
    },
  });
  const run = await prisma.aIRun.create({
    data: {
      dealershipId: id,
      conversationId: first.id,
      agent: 'SALES',
      model: 'groq:openai/gpt-oss-120b',
      promptVersion: 'assistant.base@v1',
      status: 'SUCCEEDED',
      startedAt: subHours(now, 5),
    },
  });
  const lead = await prisma.lead.create({
    data: {
      dealershipId: id,
      customerId: customer.id,
      source: 'WEB_CHAT',
      createdAt: subHours(now, 5),
    },
  });
  await prisma.toolCall.createMany({
    data: [
      {
        dealershipId: id,
        aiRunId: run.id,
        tool: 'createLead',
        arguments: {},
        result: { leadId: lead.id, status: 'NEW', created: true },
        status: 'SUCCEEDED',
        durationMs: 5,
      },
      {
        dealershipId: id,
        aiRunId: run.id,
        tool: 'searchKnowledge',
        arguments: { query: 'warranty' },
        status: 'FAILED',
        errorMessage: 'NO_RELEVANT_KNOWLEDGE',
        durationMs: 5,
      },
    ],
  });
  await prisma.agentEvent.create({
    data: {
      dealershipId: id,
      aiRunId: run.id,
      type: 'guardrail.blocked',
      payload: { violation: 'UNGROUNDED_PRICE', detail: '$1', reply: 'email jo@example.com' },
    },
  });
  const reply = await prisma.message.create({
    data: {
      dealershipId: id,
      conversationId: first.id,
      role: 'ASSISTANT',
      content: 'Hi',
      aiRunId: run.id,
    },
  });
  const feedback = await prisma.messageFeedback.create({
    data: {
      dealershipId: id,
      messageId: reply.id,
      userId: user.id,
      rating: 'NOT_HELPFUL',
      reasons: ['GROUNDING'],
    },
  });
  await prisma.leadActivity.createMany({
    data: [
      {
        dealershipId: id,
        leadId: lead.id,
        type: 'CREATED',
        actorType: 'AI',
        createdAt: subHours(now, 5),
      },
      {
        dealershipId: id,
        leadId: lead.id,
        type: 'STATUS_CHANGED',
        actorType: 'USER',
        fromValue: 'NEW',
        toValue: 'LOST',
      },
      // Not an outcome.
      { dealershipId: id, leadId: lead.id, type: 'NOTE_ADDED', actorType: 'USER', note: 'called' },
    ],
  });
  // Booked by staff, not by a tool: tied to the conversation by the customer only.
  const appointment = await prisma.appointment.create({
    data: {
      dealershipId: id,
      customerId: customer.id,
      type: 'SALES_VISIT',
      status: 'NO_SHOW',
      startsAt: subHours(now, 3),
      endsAt: addHours(subHours(now, 3), 1),
      createdAt: subMinutes(now, 30),
    },
  });
  Object.assign(ids, {
    first: first.id,
    later: later.id,
    run: run.id,
    lead: lead.id,
    reply: reply.id,
    feedback: feedback.id,
    appointment: appointment.id,
  });
});

afterAll(async () => {
  await prisma.learningSignal.deleteMany({ where: { dealershipId: id } });
  await prisma.conversationOutcome.deleteMany({ where: { dealershipId: id } });
  await prisma.messageFeedback.deleteMany({ where: { dealershipId: id } });
  await prisma.appointment.deleteMany({ where: { dealershipId: id } });
  await prisma.lead.deleteMany({ where: { dealershipId: id } });
  await prisma.message.deleteMany({ where: { dealershipId: id } });
  await prisma.aIRun.deleteMany({ where: { dealershipId: id } });
  await prisma.conversation.deleteMany({ where: { dealershipId: id } });
  await prisma.customer.deleteMany({ where: { dealershipId: id } });
  await prisma.user.deleteMany({ where: { dealershipId: id } });
  await prisma.dealership.deleteMany({ where: { id } });
  await prisma.$disconnect();
});

describe('learning scan (integration — needs PostgreSQL)', () => {
  it('links CRM outcomes to the conversation that produced them', async () => {
    await scanDealership(prisma, id, now);
    const outcomes = await prisma.conversationOutcome.findMany({
      where: { dealershipId: id },
      orderBy: { type: 'asc' },
    });
    expect(outcomes.map((o) => [o.type, o.conversationId, o.linkedBy])).toEqual([
      // The tool call wins over the customer's later conversation.
      ['LEAD_CREATED', ids.first, 'TOOL_CALL'],
      ['LEAD_LOST', ids.first, 'TOOL_CALL'],
      // No tool booked it: the customer's latest conversation before it was created.
      ['APPOINTMENT_NO_SHOW', ids.later, 'CUSTOMER'],
    ]);
  });

  it('derives signals from events, tool calls, feedback and outcomes, with personal data redacted', async () => {
    const signals = await prisma.learningSignal.findMany({ where: { dealershipId: id } });
    expect(signals.map((s) => `${s.sourceType}/${s.category}/${s.signalType}`).sort()).toEqual([
      'CRM/BOOKING_FOLLOW_UP/appointment_no_show',
      'CRM/LEAD_QUALIFICATION/lead_lost',
      'HUMAN/GROUNDING/staff_not_helpful',
      'SYSTEM/GROUNDING/guardrail_blocked',
      'TOOL/KNOWLEDGE_RETRIEVAL/no_relevant_knowledge',
    ]);
    const blocked = signals.find((s) => s.signalType === 'guardrail_blocked')!;
    expect(blocked).toMatchObject({
      status: 'OBSERVED',
      severity: 'HIGH',
      conversationId: ids.first,
      aiRunId: ids.run,
      messageId: ids.reply,
    });
    expect(JSON.stringify(signals.map((s) => s.evidence))).not.toContain('example.com');
    expect(signals.find((s) => s.sourceType === 'HUMAN')).toMatchObject({
      feedbackId: ids.feedback,
    });
  });

  it('adds nothing when the same window is scanned again (a retried job)', async () => {
    const before = await Promise.all([
      prisma.conversationOutcome.count({ where: { dealershipId: id } }),
      prisma.learningSignal.count({ where: { dealershipId: id } }),
    ]);
    expect(await scanDealership(prisma, id, now)).toEqual({ outcomes: 0, signals: 0 });
    expect(await scanDealership(prisma, id, addHours(now, 1))).toEqual({ outcomes: 0, signals: 0 });
    const after = await Promise.all([
      prisma.conversationOutcome.count({ where: { dealershipId: id } }),
      prisma.learningSignal.count({ where: { dealershipId: id } }),
    ]);
    expect(after).toEqual(before);
  });
});
