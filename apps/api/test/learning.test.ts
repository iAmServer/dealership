import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './app.js';
import {
  accessTokenFor,
  cleanup,
  createDealership,
  createUser,
  testPrisma,
  testRunId,
} from './fixtures.js';

const prisma = testPrisma();
const runId = testRunId();
const A = `test-learn-a-${runId}`;
const B = `test-learn-b-${runId}`;
const email = (who: string) => `${who}-${runId}@learn-test.example.com`;

let app: INestApplication;
const tokens = new Map<string, string>();
const ids: Record<string, string> = {};
const as = (who: string, method: 'get' | 'put' | 'patch' | 'delete', path: string) =>
  request(app.getHttpServer())
    [method](path)
    .set('Authorization', `Bearer ${tokens.get(who)}`);

beforeAll(async () => {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  for (const [who, role, dealershipId] of [
    ['super', 'SUPER_ADMIN', null],
    ['admin', 'DEALERSHIP_ADMIN', A],
    ['agent', 'SALES_AGENT', A],
    ['manager', 'SALES_MANAGER', A],
    ['other', 'SALES_MANAGER', B],
  ] as const)
    ids[who] = await createUser(prisma, { email: email(who), role, dealershipId });
  const conversation = await prisma.conversation.create({
    data: { dealershipId: A, channel: 'WEB_CHAT' },
  });
  const run = await prisma.aIRun.create({
    data: {
      dealershipId: A,
      conversationId: conversation.id,
      agent: 'SALES',
      model: 'groq:openai/gpt-oss-120b',
      promptVersion: 'assistant.base@v1',
      status: 'SUCCEEDED',
      events: {
        create: { type: 'router.intent', payload: { intent: 'SALES' } },
      },
      toolCalls: {
        create: {
          tool: 'searchKnowledge',
          arguments: { query: 'warranty' },
          result: [{ title: 'Warranty', url: 'https://x.test/w', text: '5 years', score: 0.8 }],
          trace: { chunks: [{ documentId: 'doc-1', chunkIndex: 2, score: 0.8 }] },
          status: 'SUCCEEDED',
          durationMs: 4,
        },
      },
    },
  });
  const user = await prisma.message.create({
    data: { dealershipId: A, conversationId: conversation.id, role: 'USER', content: 'Warranty?' },
  });
  const reply = await prisma.message.create({
    data: {
      dealershipId: A,
      conversationId: conversation.id,
      role: 'ASSISTANT',
      content: 'Five years.',
      aiRunId: run.id,
    },
  });
  const signal = await prisma.learningSignal.create({
    data: {
      dealershipId: A,
      sourceType: 'SYSTEM',
      category: 'GROUNDING',
      signalType: 'guardrail_blocked',
      evidence: { violation: 'UNGROUNDED_PRICE' },
      conversationId: conversation.id,
      aiRunId: run.id,
      messageId: reply.id,
      observedAt: new Date(),
      idempotencyKey: `test:${runId}`,
    },
  });
  Object.assign(ids, {
    conversation: conversation.id,
    run: run.id,
    user: user.id,
    reply: reply.id,
    signal: signal.id,
  });
  app = await createTestApp();
  for (const who of ['super', 'admin', 'agent', 'manager', 'other'])
    tokens.set(who, await accessTokenFor(app, email(who)));
});

afterAll(async () => {
  await app?.close();
  await prisma.learningSignal.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await prisma.messageFeedback.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await prisma.message.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await prisma.aIRun.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await prisma.conversation.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await cleanup(prisma, [A, B], [email('super')]);
  await prisma.$disconnect();
});

const feedbackPath = (messageId = ids.reply) =>
  `/conversations/${ids.conversation}/messages/${messageId}/feedback`;

describe('Feedback on assistant replies (integration — needs PostgreSQL)', () => {
  it('saves one rating per person and reply, updating it on a second save, with the comment redacted', async () => {
    const first = await as('agent', 'put', feedbackPath())
      .send({
        rating: 'NOT_HELPFUL',
        reasons: ['GROUNDING', 'GROUNDING'],
        comment: 'Call 506-555-0199',
      })
      .expect(200);
    expect(first.body).toMatchObject({
      rating: 'NOT_HELPFUL',
      reasons: ['GROUNDING'],
      comment: 'Call [PHONE]',
    });
    await as('agent', 'put', feedbackPath())
      .send({ rating: 'HELPFUL', reasons: ['GROUNDING'] })
      .expect(200);
    const rows = await prisma.messageFeedback.findMany({ where: { messageId: ids.reply } });
    expect(rows).toEqual([
      expect.objectContaining({ rating: 'HELPFUL', reasons: [], comment: null }),
    ]);
    const mine = await as('agent', 'get', `/conversations/${ids.conversation}/feedback`).expect(
      200,
    );
    expect(mine.body).toEqual({ [ids.reply!]: expect.objectContaining({ rating: 'HELPFUL' }) });
    expect(
      await prisma.auditLog.count({ where: { dealershipId: A, action: 'message_feedback.save' } }),
    ).toBe(2);
  });

  it('is 404 for a customer message or another dealership’s reply, and 403 for the super admin', async () => {
    await as('agent', 'put', feedbackPath(ids.user)).send({ rating: 'HELPFUL' }).expect(404);
    await as('other', 'put', feedbackPath()).send({ rating: 'HELPFUL' }).expect(404);
    await as('super', 'put', feedbackPath())
      .set('X-Dealership-Id', A)
      .send({ rating: 'HELPFUL' })
      .expect(403);
    await as('agent', 'put', feedbackPath()).send({ rating: 'MEH' }).expect(400);
  });

  it('removes only the caller’s own rating', async () => {
    await as('manager', 'put', feedbackPath()).send({ rating: 'NOT_HELPFUL' }).expect(200);
    await as('agent', 'delete', feedbackPath()).expect(204);
    const rows = await prisma.messageFeedback.findMany({ where: { messageId: ids.reply } });
    expect(rows.map((row) => row.userId)).toEqual([ids.manager]);
  });
});

describe('Reply trace (integration — needs PostgreSQL)', () => {
  it('shows the prompt and model, events, retrieved chunks, feedback, outcomes and signals', async () => {
    const { body } = await as(
      'manager',
      'get',
      `${feedbackPath().replace('/feedback', '/trace')}`,
    ).expect(200);
    expect(body).toMatchObject({
      messageId: ids.reply,
      content: 'Five years.',
      run: {
        id: ids.run,
        model: 'groq:openai/gpt-oss-120b',
        promptVersion: 'assistant.base@v1',
        events: [expect.objectContaining({ type: 'router.intent' })],
        toolCalls: [expect.objectContaining({ tool: 'searchKnowledge' })],
      },
      retrieved: [
        {
          query: 'warranty',
          title: 'Warranty',
          url: 'https://x.test/w',
          score: 0.8,
          documentId: 'doc-1',
          chunkIndex: 2,
        },
      ],
      feedback: [expect.objectContaining({ userId: ids.manager, rating: 'NOT_HELPFUL' })],
      outcomes: [],
      signals: [expect.objectContaining({ id: ids.signal, signalType: 'guardrail_blocked' })],
    });
  });

  it('needs analytics access, and hides other dealerships’ replies', async () => {
    const path = feedbackPath().replace('/feedback', '/trace');
    await as('agent', 'get', path).expect(403);
    await as('other', 'get', path).expect(404);
  });
});

describe('Signal review (integration — needs PostgreSQL)', () => {
  it('is for the super admin only, inside the dealership they select', async () => {
    await as('admin', 'get', '/learning/signals').expect(403);
    await as('manager', 'get', '/learning/signals').expect(403);
    const list = await as('super', 'get', '/learning/signals?status=OBSERVED')
      .set('X-Dealership-Id', A)
      .expect(200);
    expect(list.body).toMatchObject({ total: 1, items: [{ id: ids.signal, status: 'OBSERVED' }] });
    const other = await as('super', 'get', '/learning/signals')
      .set('X-Dealership-Id', B)
      .expect(200);
    expect(other.body.total).toBe(0);
  });

  it('confirms or dismisses a signal, recording who reviewed it; 404 from another dealership', async () => {
    await as('super', 'patch', `/learning/signals/${ids.signal}`)
      .set('X-Dealership-Id', B)
      .send({ status: 'DISMISSED' })
      .expect(404);
    const { body } = await as('super', 'patch', `/learning/signals/${ids.signal}`)
      .set('X-Dealership-Id', A)
      .send({ status: 'CONFIRMED', note: 'Real pricing gap' })
      .expect(200);
    expect(body).toMatchObject({ status: 'CONFIRMED', reviewNote: 'Real pricing gap' });
    const row = await prisma.learningSignal.findUniqueOrThrow({ where: { id: ids.signal } });
    expect(row).toMatchObject({ reviewedById: ids.super, status: 'CONFIRMED' });
    await as('super', 'patch', `/learning/signals/${ids.signal}`)
      .set('X-Dealership-Id', A)
      .send({ status: 'OBSERVED' })
      .expect(400);
  });
});
