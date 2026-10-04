import { ScriptedChatModel } from '@dealership/ai';
import type { ChatServerEvent } from '@dealership/types';
import { AIMessage } from '@langchain/core/messages';
import { MemorySaver } from '@langchain/langgraph';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { CHAT_MODEL_FACTORY, CHECKPOINTER } from '../src/ai/ai.tokens.js';
import { CHAT_LIMITS, DEFAULT_CHAT_LIMITS } from '../src/chat/chat.tokens.js';
import { createTestApp } from './app.js';
import { cleanup, createDealership, testPrisma, testRunId } from './fixtures.js';

const prisma = testPrisma();
const runId = testRunId();
const A = `test-socket-a-${runId}`;
const widgetKey = `wk_test_socket_${runId}`;
const model = new ScriptedChatModel((call) => {
  if (call.system.startsWith('Classify')) return 'RECEPTION';
  if (call.messages.at(-1)?.constructor.name === 'ToolMessage')
    return 'We are open Saturday from nine to five, see you soon.';
  return new AIMessage({
    content: '',
    tool_calls: [{ id: 't1', name: 'getDealershipInfo', args: {} }],
  });
});

let app: INestApplication;
let wsUrl = '';

beforeAll(async () => {
  await createDealership(prisma, A);
  await prisma.chatWidget.create({ data: { dealershipId: A, key: widgetKey } });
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
  wsUrl = `${(await app.getUrl()).replace('http', 'ws').replace('[::1]', 'localhost')}/chat/ws`;
});

afterAll(async () => {
  await app?.close();
  await prisma.aIRun.deleteMany({ where: { dealershipId: A } });
  await prisma.conversation.deleteMany({ where: { dealershipId: A } });
  await cleanup(prisma, [A], []);
  await prisma.$disconnect();
});

/** A socket that collects server events, with a helper to wait for one. */
async function connect(origin?: string) {
  const socket = new WebSocket(wsUrl, origin ? { origin } : {});
  const events: ChatServerEvent[] = [];
  socket.on('message', (raw) => events.push(JSON.parse(String(raw)) as ChatServerEvent));
  await new Promise((resolve, reject) => socket.once('open', resolve).once('error', reject));
  const until = async (event: ChatServerEvent['event']) => {
    for (let i = 0; i < 200 && !events.some((e) => e.event === event); i++)
      await new Promise((resolve) => setTimeout(resolve, 25));
    return events.find((e) => e.event === event);
  };
  const emit = (event: string, data: unknown) => socket.send(JSON.stringify({ event, data }));
  return { socket, events, until, emit };
}

const startChat = async () =>
  (await request(app.getHttpServer()).post('/chat/sessions').send({ widgetKey }).expect(201)).body;

describe('chat WebSocket (integration — needs PostgreSQL and Redis)', () => {
  it('streams progress, then the approved reply in chunks', async () => {
    const chat = await startChat();
    const client = await connect('https://www.rallye.example.com');
    client.emit('auth', { token: chat.sessionToken });
    expect(await client.until('ready')).toMatchObject({
      data: { conversationId: chat.conversationId, messages: [] },
    });
    client.emit('message', { content: 'What time do you close on Saturday?' });
    const reply = await client.until('reply');
    client.socket.close();

    expect(client.events.map((e) => e.event)).toEqual([
      'ready',
      'accepted',
      'status',
      'status',
      ...client.events.filter((e) => e.event === 'reply.delta').map(() => 'reply.delta'),
      'reply',
    ]);
    expect(client.events.filter((e) => e.event === 'status').map((e) => e.data)).toEqual([
      { stage: 'thinking' },
      { stage: 'tool', tool: 'getDealershipInfo' },
    ]);
    const streamed = client.events
      .filter(
        (e): e is Extract<ChatServerEvent, { event: 'reply.delta' }> => e.event === 'reply.delta',
      )
      .map((e) => e.data.text)
      .join('');
    expect(streamed).toBe('We are open Saturday from nine to five, see you soon.');
    expect(client.events.filter((e) => e.event === 'reply.delta').length).toBeGreaterThan(1);
    expect(reply).toMatchObject({ data: { handedOff: false, message: { content: streamed } } });
  });

  it('refuses unknown tokens and messages before authentication', async () => {
    const early = await connect();
    early.emit('message', { content: 'hi' });
    expect(await early.until('error')).toMatchObject({ data: { code: 'CHAT_SESSION_INVALID' } });
    early.socket.close();

    const bad = await connect();
    const closed = new Promise<number>((resolve) => bad.socket.once('close', resolve));
    bad.emit('auth', { token: 'nope' });
    expect(await bad.until('error')).toMatchObject({ data: { code: 'CHAT_SESSION_INVALID' } });
    expect(await closed).toBe(4401);
  });

  it('applies the widget allowed origins to sockets too', async () => {
    const chat = await startChat();
    await prisma.chatWidget.update({
      where: { dealershipId: A },
      data: { allowedOrigins: ['https://www.rallye.example.com'] },
    });
    try {
      const outsider = await connect('https://evil.example.net');
      outsider.emit('auth', { token: chat.sessionToken });
      expect(await outsider.until('error')).toMatchObject({ data: { code: 'AUTH_FORBIDDEN' } });
      outsider.socket.close();
      const allowed = await connect('https://www.rallye.example.com');
      allowed.emit('auth', { token: chat.sessionToken });
      expect(await allowed.until('ready')).toBeDefined();
      allowed.socket.close();
    } finally {
      await prisma.chatWidget.update({ where: { dealershipId: A }, data: { allowedOrigins: [] } });
    }
  });
});

describe('CORS for the widget', () => {
  it('allows cross-origin calls to the public chat routes only', async () => {
    const preflight = await request(app.getHttpServer())
      .options('/chat/sessions')
      .set('Origin', 'https://www.rallye.example.com')
      .set('Access-Control-Request-Method', 'POST')
      .expect(204);
    expect(preflight.headers).toMatchObject({
      'access-control-allow-origin': 'https://www.rallye.example.com',
      'access-control-allow-headers': 'content-type, x-chat-session',
    });
    expect(preflight.headers['access-control-allow-credentials']).toBeUndefined();
    const admin = await request(app.getHttpServer())
      .get('/chat/widget')
      .set('Origin', 'https://www.rallye.example.com');
    expect(admin.headers['access-control-allow-origin']).toBeUndefined();
  });
});
