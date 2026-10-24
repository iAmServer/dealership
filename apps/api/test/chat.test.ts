import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { AIConfig, ApiEnv } from '@dealership/config/node';
import { AI_CONFIG } from '../src/ai/ai.tokens.js';
import { API_ENV } from '../src/config/api-env.js';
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
const A = `test-chat-a-${runId}`;
const B = `test-chat-b-${runId}`;
const email = (who: string) => `${who}-${runId}@chat-test.example.com`;

let app: INestApplication;
const tokens = new Map<string, string>();
let widgetKey = '';
const http = () => request(app.getHttpServer());
const staff = (method: 'get' | 'patch' | 'post', path: string, who = 'admin') =>
  http()
    [method](path)
    .set('Authorization', `Bearer ${tokens.get(who)}`);
const startChat = (body: object = { widgetKey }, origin?: string) => {
  const req = http().post('/chat/sessions');
  if (origin) req.set('Origin', origin);
  return req.send(body);
};
const say = (token: string, content: string) =>
  http().post('/chat/messages').set('X-Chat-Session', token).send({ content });

beforeAll(async () => {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  await prisma.dealership.update({ where: { id: B }, data: { defaultLocale: 'fr-CA' } });
  await createUser(prisma, { email: email('admin'), role: 'DEALERSHIP_ADMIN', dealershipId: A });
  await createUser(prisma, { email: email('agent'), role: 'SALES_AGENT', dealershipId: A });
  await createUser(prisma, { email: email('admin-b'), role: 'DEALERSHIP_ADMIN', dealershipId: B });
  app = await createTestApp((builder) =>
    builder.overrideProvider(CHAT_LIMITS).useValue({
      ...DEFAULT_CHAT_LIMITS,
      messagesPerMinute: 3,
      keyPrefix: `test-${runId}:ratelimit`,
    }),
  );
  for (const who of ['admin', 'agent', 'admin-b'])
    tokens.set(who, await accessTokenFor(app, email(who)));
  widgetKey = (await staff('get', '/chat/widget').expect(200)).body.key;
});

afterAll(async () => {
  await app?.close();
  await prisma.conversation.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await cleanup(prisma, [A, B], []);
  await prisma.$disconnect();
});

describe('web chat sessions (integration — needs PostgreSQL and Redis)', () => {
  it('starts an anonymous chat for the dealership of the widget key, in the page language', async () => {
    expect(widgetKey).toMatch(/^wk_/);
    const { body } = await startChat({ widgetKey, locale: 'fr-CA' }).expect(201);
    expect(body).toMatchObject({
      sessionToken: expect.any(String),
      locale: 'fr-CA',
      dealershipName: `Test ${A}`,
    });
    const conversation = await prisma.conversation.findUniqueOrThrow({
      where: { id: body.conversationId },
      include: { chatSession: true },
    });
    expect(conversation).toMatchObject({ dealershipId: A, channel: 'WEB_CHAT', locale: 'fr-CA' });
    // Only a hash of the token is stored.
    expect(conversation.chatSession?.tokenHash).not.toBe(body.sessionToken);
  });

  it("falls back to the dealership's default language", async () => {
    const widgetB = (await staff('get', '/chat/widget', 'admin-b').expect(200)).body.key;
    expect((await startChat({ widgetKey: widgetB }).expect(201)).body.locale).toBe('fr-CA');
  });

  it('stores visitor messages and shows them back, never tool or system messages', async () => {
    const { body } = await startChat().expect(201);
    const sent = await say(body.sessionToken, '  Do you have a Rogue in stock?  ').expect(201);
    // No AI key in tests: a fixed reply, and the conversation goes to staff.
    expect(sent.body).toMatchObject({
      message: { role: 'USER', content: 'Do you have a Rogue in stock?' },
      reply: {
        role: 'ASSISTANT',
        content: 'Thanks for your message! Our team will get back to you shortly.',
      },
      handedOff: true,
    });
    await prisma.message.createMany({
      data: [
        {
          dealershipId: A,
          conversationId: body.conversationId,
          role: 'TOOL',
          content: '{"secret":1}',
        },
        {
          dealershipId: A,
          conversationId: body.conversationId,
          role: 'ASSISTANT',
          content: 'Yes, three.',
        },
      ],
    });
    const transcript = await http()
      .get('/chat/messages')
      .set('X-Chat-Session', body.sessionToken)
      .expect(200);
    expect(
      transcript.body.map((m: { role: string; content: string }) => [m.role, m.content]),
    ).toEqual([
      ['USER', 'Do you have a Rogue in stock?'],
      ['ASSISTANT', 'Thanks for your message! Our team will get back to you shortly.'],
      ['ASSISTANT', 'Yes, three.'],
    ]);
  });

  it('rejects missing or unknown session tokens, and closed conversations', async () => {
    const invalid = await http().get('/chat/messages').expect(401);
    expect(invalid.body.code).toBe('CHAT_SESSION_INVALID');
    await say('not-a-real-token', 'hello').expect(401);
    const { body } = await startChat().expect(201);
    await prisma.conversation.update({
      where: { id: body.conversationId },
      data: { status: 'CLOSED' },
    });
    expect((await say(body.sessionToken, 'hello?').expect(409)).body.code).toBe('CONFLICT');
  });

  it('validates input and rate-limits messages per session', async () => {
    const { body } = await startChat().expect(201);
    await say(body.sessionToken, '   ').expect(400);
    await say(body.sessionToken, 'x'.repeat(2001)).expect(400);
    for (let i = 0; i < 3; i++) await say(body.sessionToken, `message ${i}`).expect(201);
    expect((await say(body.sessionToken, 'one too many').expect(429)).body.code).toBe(
      'RATE_LIMITED',
    );
    // Another session isn't affected.
    const other = await startChat().expect(201);
    await say(other.body.sessionToken, 'hi').expect(201);
  });

  it('only works on allowed websites once origins are set, and not at all when disabled', async () => {
    await staff('patch', '/chat/widget')
      .send({ allowedOrigins: ['https://www.rallye.example.com'] })
      .expect(200);
    await startChat({ widgetKey }, 'https://www.rallye.example.com').expect(201);
    await startChat({ widgetKey }, 'https://evil.example.net').expect(403);
    await startChat({ widgetKey }).expect(403);
    await staff('patch', '/chat/widget').send({ allowedOrigins: [], enabled: false }).expect(200);
    await startChat().expect(404);
    await startChat({ widgetKey: 'wk_unknown_key_123' }).expect(404);
    await staff('patch', '/chat/widget').send({ enabled: true }).expect(200);
  });

  it('offers a call with the assistant: chat, a choice, or call only; its colour and side; public by key', async () => {
    const config = () =>
      http()
        .get(`/chat/widget-config?key=${widgetKey}`)
        .set('Origin', 'https://dealer.example.com');
    // Read from the dealership's own website, like the chat routes.
    expect((await config()).headers['access-control-allow-origin']).toBe(
      'https://dealer.example.com',
    );
    // No Groq key on the platform: chat only, and calling can't be turned on.
    const ai = app.get<AIConfig>(AI_CONFIG);
    const env = app.get<ApiEnv>(API_ENV);
    const platformKey = ai.apiKey;
    const livekit = {
      LIVEKIT_URL: env.LIVEKIT_URL,
      LIVEKIT_API_KEY: env.LIVEKIT_API_KEY,
      LIVEKIT_API_SECRET: env.LIVEKIT_API_SECRET,
      VOICE_AGENT_SECRET: env.VOICE_AGENT_SECRET,
    };
    ai.apiKey = undefined;
    Object.assign(env, {
      LIVEKIT_URL: 'wss://test.livekit.example',
      LIVEKIT_API_KEY: 'key',
      LIVEKIT_API_SECRET: 'secret',
      VOICE_AGENT_SECRET: 'voice-agent-secret-0123456789abcdef',
    });
    try {
      expect((await config().expect(200)).body).toEqual({
        dealershipName: `Test ${A}`,
        mode: 'CHAT',
        color: '#151515',
        position: 'RIGHT',
      });
      expect((await staff('get', '/chat/widget').expect(200)).body).toMatchObject({
        voiceAvailable: false,
      });
      const refused = await staff('patch', '/chat/widget').send({ mode: 'ASK' }).expect(400);
      expect(refused.body).toMatchObject({
        code: 'VOICE_UNAVAILABLE',
        details: [expect.objectContaining({ path: 'mode' })],
      });
      // The phone number is gone: a call happens in the browser.
      await staff('patch', '/chat/widget').send({ callNumber: '5065550100' }).expect(400);
      await staff('patch', '/chat/widget').send({ color: 'red' }).expect(400);

      // A Groq key without LiveKit isn't enough (ADR-0011).
      ai.apiKey = 'gsk-test';
      const url = env.LIVEKIT_URL;
      env.LIVEKIT_URL = undefined;
      await staff('patch', '/chat/widget').send({ mode: 'ASK' }).expect(400);
      env.LIVEKIT_URL = url;

      // With LiveKit and a Groq key, calls can be answered.
      const saved = await staff('patch', '/chat/widget')
        .send({ mode: 'ASK', color: '#0055AA', position: 'LEFT' })
        .expect(200);
      expect(saved.body).toMatchObject({
        mode: 'ASK',
        voiceAvailable: true,
        color: '#0055aa',
        position: 'LEFT',
      });
      expect((await config().expect(200)).body).toEqual({
        dealershipName: `Test ${A}`,
        mode: 'ASK',
        color: '#0055aa',
        position: 'LEFT',
      });
      await staff('patch', '/chat/widget').send({ mode: 'CALL' }).expect(200);
      expect((await config()).body).toMatchObject({ mode: 'CALL' });
      // The key removed later: the widget falls back to chat.
      ai.apiKey = undefined;
      expect((await config()).body).toMatchObject({ mode: 'CHAT' });

      // A disabled widget shows nothing; unknown keys neither.
      await staff('patch', '/chat/widget').send({ enabled: false }).expect(200);
      await config().expect(404);
      await http().get('/chat/widget-config?key=wk_unknown_key').expect(404);
    } finally {
      ai.apiKey = platformKey;
      Object.assign(env, livekit);
      await prisma.chatWidget.update({
        where: { dealershipId: A },
        data: { mode: 'CHAT', color: '#151515', position: 'RIGHT', enabled: true },
      });
    }
  });

  it('rotates the key: the old one stops working at once', async () => {
    const old = widgetKey;
    widgetKey = (await staff('post', '/chat/widget/rotate').expect(201)).body.key;
    expect(widgetKey).not.toBe(old);
    await startChat({ widgetKey: old }).expect(404);
    await startChat().expect(201);
    await staff('get', '/chat/widget', 'agent').expect(403);
  });
});

describe('staff conversation views (integration — needs PostgreSQL)', () => {
  it('lists and shows the dealership conversations with a preview and the full transcript', async () => {
    const { body } = await startChat().expect(201);
    await say(body.sessionToken, 'Hours on Saturday?').expect(201);
    const list = await staff('get', '/conversations?channel=WEB_CHAT').expect(200);
    expect(list.body.items[0]).toMatchObject({
      id: body.conversationId,
      status: 'AWAITING_HUMAN',
      preview: 'Thanks for your message! Our team will get back to you shortly.',
    });
    const detail = await staff('get', `/conversations/${body.conversationId}`, 'agent').expect(200);
    expect(detail.body).toMatchObject({
      handoffReason: 'AI_UNAVAILABLE',
      handoffSummary: { reason: 'AI_UNAVAILABLE', conversationSummary: '“Hours on Saturday?”' },
    });
    expect(detail.body.messages.map((m: { role: string }) => m.role)).toEqual([
      'USER',
      'ASSISTANT',
    ]);
  });

  it("hides another dealership's conversations", async () => {
    const { body } = await startChat().expect(201);
    await staff('get', `/conversations/${body.conversationId}`, 'admin-b').expect(404);
    const list = await staff('get', '/conversations', 'admin-b').expect(200);
    expect(list.body.items.every((c: { id: string }) => c.id !== body.conversationId)).toBe(true);
  });
});
