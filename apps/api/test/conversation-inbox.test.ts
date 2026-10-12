import { AIMessage } from '@langchain/core/messages';
import { ScriptedChatModel, type ScriptedCall } from '@dealership/ai';
import type { ChatServerEvent, StaffServerEvent } from '@dealership/types';
import { MemorySaver } from '@langchain/langgraph';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { CHAT_MODEL_FACTORY, CHECKPOINTER } from '../src/ai/ai.tokens.js';
import { CHAT_LIMITS, DEFAULT_CHAT_LIMITS } from '../src/chat/chat.tokens.js';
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
const A = `test-inbox-a-${runId}`;
const B = `test-inbox-b-${runId}`;
const widgetKey = `wk_test_inbox_${runId}`;
const email = (who: string) => `${who}-${runId}@inbox-test.example.com`;

/** Hands off when asked for a person; otherwise answers. Records what the agent saw. */
const model = new ScriptedChatModel((call: ScriptedCall) => {
  if (call.system.startsWith('Classify')) return 'RECEPTION';
  if (call.system.startsWith('Triage')) return '{"topic": "OTHER"}';
  if (call.system.startsWith('Summarize')) return 'Customer wants a person.';
  // Asked for a person, the agent hands off (it already has what it needs).
  if (/real person/.test(String(call.messages.at(-1)?.content)))
    return new AIMessage({
      content: '',
      tool_calls: [
        {
          id: 'h1',
          name: 'requestHumanHandoff',
          args: { reason: 'CUSTOMER_REQUEST', summary: 'The customer asked for a person.' },
        },
      ],
    });
  return 'Happy to help again.';
});

let app: INestApplication;
let baseWs = '';
const tokens = new Map<string, string>();
const userIds = new Map<string, string>();
const http = () => request(app.getHttpServer());
const as = (who: string, method: 'get' | 'post' | 'put', path: string) =>
  http()
    [method](path)
    .set('Authorization', `Bearer ${tokens.get(who)}`);

async function socket<E extends { event: string }>(path: string) {
  const ws = new WebSocket(`${baseWs}${path}`);
  const events: E[] = [];
  ws.on('message', (raw) => events.push(JSON.parse(String(raw)) as E));
  await new Promise((resolve, reject) => ws.once('open', resolve).once('error', reject));
  const until = async (match: (e: E) => boolean) => {
    for (let i = 0; i < 200 && !events.some(match); i++)
      await new Promise((resolve) => setTimeout(resolve, 25));
    return events.find(match);
  };
  const emit = (event: string, data: unknown) => ws.send(JSON.stringify({ event, data }));
  return { ws, events, until, emit };
}

beforeAll(async () => {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  await prisma.chatWidget.create({ data: { dealershipId: A, key: widgetKey } });
  const users = [
    ['agent', 'SALES_AGENT', A],
    ['service', 'SERVICE_MANAGER', A],
    ['other', 'DEALERSHIP_ADMIN', B],
  ] as const;
  for (const [who, role, dealershipId] of users)
    userIds.set(who, await createUser(prisma, { email: email(who), role, dealershipId }));
  app = await createTestApp((builder) =>
    builder
      .overrideProvider(CHAT_MODEL_FACTORY)
      .useValue(() => model)
      .overrideProvider(CHECKPOINTER)
      .useValue(new MemorySaver())
      .overrideProvider(CHAT_LIMITS)
      .useValue({ ...DEFAULT_CHAT_LIMITS, keyPrefix: `test-${runId}:ratelimit` }),
  );
  await app.listen(0);
  baseWs = (await app.getUrl()).replace('http', 'ws').replace('[::1]', 'localhost');
  for (const [who] of users) tokens.set(who, await accessTokenFor(app, email(who)));
});

afterAll(async () => {
  await app?.close();
  await prisma.aIRun.deleteMany({ where: { dealershipId: A } });
  await prisma.conversation.deleteMany({ where: { dealershipId: A } });
  await cleanup(prisma, [A, B], []);
  await prisma.$disconnect();
});

describe('handoff inbox (integration — needs PostgreSQL and Redis)', () => {
  it('takes over, replies live to the customer, hands back to the assistant and closes', async () => {
    const staff = await socket<StaffServerEvent>('/staff/ws');
    staff.emit('auth', { token: tokens.get('agent') });
    expect(await staff.until((e) => e.event === 'ready')).toMatchObject({
      data: { dealershipId: A },
    });
    const otherStaff = await socket<StaffServerEvent>('/staff/ws');
    otherStaff.emit('auth', { token: tokens.get('other') });
    await otherStaff.until((e) => e.event === 'ready');

    // The customer asks for a person, over the chat socket.
    const session = (await http().post('/chat/sessions').send({ widgetKey }).expect(201)).body;
    const customer = await socket<ChatServerEvent>('/chat/ws');
    customer.emit('auth', { token: session.sessionToken });
    await customer.until((e) => e.event === 'ready');
    customer.emit('message', { content: 'Hi, can I talk to a real person?' });
    expect(await customer.until((e) => e.event === 'reply')).toMatchObject({
      data: { handedOff: true },
    });
    const id = session.conversationId as string;
    expect(
      await staff.until(
        (e) => e.event === 'conversation.updated' && e.data.status === 'AWAITING_HUMAN',
      ),
    ).toBeDefined();

    const inbox = await as('agent', 'get', '/conversations?status=AWAITING_HUMAN').expect(200);
    expect(inbox.body.items.map((c: { id: string }) => c.id)).toContain(id);
    const detail = await as('agent', 'get', `/conversations/${id}`).expect(200);
    expect(detail.body).toMatchObject({
      handoffReason: 'CUSTOMER_REQUEST',
      handoffSummary: { conversationSummary: 'The customer asked for a person.' },
    });

    // Take over, then reply: the customer sees it live.
    const taken = await as('agent', 'post', `/conversations/${id}/take-over`).expect(200);
    expect(taken.body).toMatchObject({
      status: 'HUMAN_ACTIVE',
      assignedUser: { id: userIds.get('agent') },
    });
    await as('agent', 'post', `/conversations/${id}/messages`)
      .send({ content: 'Hi! Marc here from the sales team.' })
      .expect(201);
    expect(await customer.until((e) => e.event === 'message')).toMatchObject({
      data: { role: 'HUMAN_AGENT', content: 'Hi! Marc here from the sales team.' },
    });

    // While staff have it, the assistant stays quiet, and staff see the customer's message live.
    customer.emit('message', { content: 'Great, I want a test drive next week.' });
    await staff.until(
      (e) =>
        e.event === 'message.created' &&
        e.data.message.content === 'Great, I want a test drive next week.',
    );
    const quiet = await as('agent', 'get', `/conversations/${id}`).expect(200);
    expect(quiet.body.messages.at(-1)).toMatchObject({ role: 'USER' });

    // Hand back: the assistant answers again, knowing what was said meanwhile.
    await as('agent', 'post', `/conversations/${id}/hand-back`).expect(200);
    const before = model.calls.length;
    const reply = await http()
      .post('/chat/messages')
      .set('X-Chat-Session', session.sessionToken)
      .send({ content: 'Thanks, anything else I should bring?' })
      .expect(201);
    expect(reply.body).toMatchObject({
      handedOff: false,
      reply: { content: 'Happy to help again.' },
    });
    const agentCall = model.calls.slice(before).find((c) => c.system.startsWith('You are'))!;
    const seen = agentCall.messages.map((m) => String(m.content));
    expect(seen).toEqual(
      expect.arrayContaining([
        'Hi! Marc here from the sales team.',
        'Great, I want a test drive next week.',
      ]),
    );

    // Close: no more replies.
    await as('agent', 'post', `/conversations/${id}/close`).expect(200);
    const closed = await as('agent', 'post', `/conversations/${id}/messages`)
      .send({ content: 'One more thing' })
      .expect(409);
    expect(closed.body.code).toBe('CONVERSATION_CLOSED');

    // Another dealership never saw any of it.
    expect(otherStaff.events.filter((e) => e.event !== 'ready')).toEqual([]);
    for (const s of [staff, otherStaff, customer]) s.ws.close();

    const audit = await prisma.auditLog.findMany({
      where: { dealershipId: A, entityId: id },
      orderBy: { createdAt: 'asc' },
    });
    expect(audit.map((a) => a.action)).toEqual([
      'conversation.take_over',
      'conversation.reply',
      'conversation.hand_back',
      'conversation.close',
    ]);
  });

  it('assigns only to active staff of the same dealership', async () => {
    const session = (await http().post('/chat/sessions').send({ widgetKey }).expect(201)).body;
    const id = session.conversationId as string;
    await as('agent', 'put', `/conversations/${id}/assignment`)
      .send({ assignedUserId: userIds.get('other') })
      .expect(400);
    const assigned = await as('agent', 'put', `/conversations/${id}/assignment`)
      .send({ assignedUserId: userIds.get('service') })
      .expect(200);
    expect(assigned.body.assignedUser).toMatchObject({ id: userIds.get('service') });
    const mine = await as('service', 'get', '/conversations?assignedUserId=me').expect(200);
    expect(mine.body.items.map((c: { id: string }) => c.id)).toEqual([id]);
    await as('agent', 'put', `/conversations/${id}/assignment`)
      .send({ assignedUserId: null })
      .expect(200);
  });

  it("is invisible to another dealership's staff, and rejects a bad socket token", async () => {
    const session = (await http().post('/chat/sessions').send({ widgetKey }).expect(201)).body;
    await as('other', 'post', `/conversations/${session.conversationId}/take-over`).expect(404);
    const stranger = await socket<StaffServerEvent>('/staff/ws');
    const closed = new Promise<number>((resolve) => stranger.ws.once('close', resolve));
    stranger.emit('auth', { token: 'not-a-token' });
    expect(await closed).toBe(4401);
  });
});
