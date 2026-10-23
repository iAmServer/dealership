import { ScriptedChatModel, speechPieces, type ScriptedCall } from '@dealership/ai';
import type { Locale, VoiceServerEvent } from '@dealership/types';
import { HumanMessage } from '@langchain/core/messages';
import { MemorySaver } from '@langchain/langgraph';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import { aiConfigFromEnv, apiEnvSchema, parseEnv, type AIConfig } from '@dealership/config/node';
import { AI_CONFIG, CHAT_MODEL_FACTORY, CHECKPOINTER } from '../src/ai/ai.tokens.js';
import { CHAT_LIMITS, DEFAULT_CHAT_LIMITS } from '../src/chat/chat.tokens.js';
import { SPEECH_ENGINE, type SpeechEngine } from '../src/chat/voice.js';
import { createTestApp } from './app.js';
import { cleanup, createDealership, testPrisma, testRunId } from './fixtures.js';

const prisma = testPrisma();
const runId = testRunId();
const A = `test-voice-a-${runId}`;
const widgetKey = `wk_test_voice_${runId}`;

/** What the agent was asked, to check spoken turns get the voice instructions. */
const systems: string[] = [];
const model = new ScriptedChatModel((call: ScriptedCall) => {
  if (call.system.startsWith('Classify')) return 'RECEPTION';
  if (call.system.startsWith('Triage')) return '{"topic": "OTHER"}';
  systems.push(call.system);
  const said = String(
    [...call.messages].reverse().find((m) => m instanceof HumanMessage)?.content ?? '',
  );
  if (/bonjour/i.test(said)) return 'Bonjour! Comment puis-je vous aider?';
  return 'Happy to help. What are you looking for? We have lots of choice.';
});

/**
 * Fake speech: the "audio" the browser sends is the text itself, and each spoken
 * sentence comes back as its own bytes. English has a voice, French doesn't.
 */
let failAfter: number | undefined;
let hold: Promise<void> | undefined;
const speech: SpeechEngine = {
  transcribe: async (audio) => ({ text: Buffer.from(audio).toString('utf8').trim() }),
  canSpeak: (locale: Locale) => locale === 'en',
  async *synthesize(text) {
    let index = 0;
    for (const piece of speechPieces(text)) {
      if (failAfter !== undefined && index >= failAfter) throw new Error('voice down');
      if (index === 1 && hold) await hold;
      yield { text: piece, audio: Buffer.from(piece), mimeType: 'audio/wav' };
      index++;
    }
  },
};

let app: INestApplication;
let baseWs = '';
/** The platform's Groq key: calls can be answered. */
const ai: AIConfig = { apiKey: 'gsk-test', models: aiConfigFromEnv(parseEnv(apiEnvSchema)).models };

async function startChat(locale: Locale = 'en') {
  const { body } = await request(app.getHttpServer())
    .post('/chat/sessions')
    .send({ widgetKey, locale })
    .expect(201);
  return body as { sessionToken: string; conversationId: string };
}

type Received = VoiceServerEvent | { event: 'binary'; text: string };

async function call(token: string, mimeType = 'audio/webm;codecs=opus') {
  const ws = new WebSocket(`${baseWs}/chat/voice`);
  const events: Received[] = [];
  ws.on('message', (raw, isBinary) =>
    events.push(
      isBinary
        ? { event: 'binary', text: String(raw) }
        : (JSON.parse(String(raw)) as VoiceServerEvent),
    ),
  );
  const closed = new Promise<number>((resolve) => ws.once('close', resolve));
  await new Promise((resolve, reject) => ws.once('open', resolve).once('error', reject));
  const until = async (match: (e: Received) => boolean) => {
    for (let i = 0; i < 200 && !events.some(match); i++)
      await new Promise((resolve) => setTimeout(resolve, 25));
    return events.find(match);
  };
  const emit = (event: string, data?: unknown) => ws.send(JSON.stringify({ event, data }));
  const say = (text: string) => ws.send(Buffer.from(text), { binary: true });
  emit('auth', { token, mimeType });
  return { ws, events, until, emit, say, closed };
}

beforeAll(async () => {
  await createDealership(prisma, A);
  await prisma.chatWidget.create({ data: { dealershipId: A, key: widgetKey, mode: 'ASK' } });
  app = await createTestApp((builder) =>
    builder
      .overrideProvider(CHAT_MODEL_FACTORY)
      .useValue(() => model)
      .overrideProvider(AI_CONFIG)
      .useValue(ai)
      .overrideProvider(SPEECH_ENGINE)
      .useValue(speech)
      .overrideProvider(CHECKPOINTER)
      .useValue(new MemorySaver())
      .overrideProvider(CHAT_LIMITS)
      .useValue({ ...DEFAULT_CHAT_LIMITS, keyPrefix: `test-${runId}:ratelimit` }),
  );
  await app.listen(0);
  baseWs = (await app.getUrl()).replace('http', 'ws').replace('[::1]', 'localhost');
});

afterAll(async () => {
  await app?.close();
  await prisma.aIRun.deleteMany({ where: { dealershipId: A } });
  await prisma.conversation.deleteMany({ where: { dealershipId: A } });
  await cleanup(prisma, [A], []);
  await prisma.$disconnect();
});

describe('voice calls from the widget (integration — needs PostgreSQL and Redis)', () => {
  it('hears the customer, answers as in the chat, and speaks the reply one sentence at a time', async () => {
    const chat = await startChat();
    const phone = await call(chat.sessionToken);
    expect(await phone.until((e) => e.event === 'ready')).toEqual({
      event: 'ready',
      data: { conversationId: chat.conversationId, locale: 'en' },
    });
    systems.length = 0;
    phone.say('Hi, I need a car');
    expect(await phone.until((e) => e.event === 'heard')).toMatchObject({
      data: { role: 'USER', content: 'Hi, I need a car' },
    });
    await phone.until((e) => e.event === 'audio.end');
    const reply = phone.events.find((e) => e.event === 'reply');
    expect(reply).toMatchObject({
      data: {
        message: { role: 'ASSISTANT', content: expect.stringMatching(/^Happy to help\./) },
        handedOff: false,
        speech: 'audio',
        locale: 'en',
      },
    });
    // Each sentence: its text, then its audio.
    const spoken = phone.events.filter((e) => e.event === 'audio' || e.event === 'binary');
    expect(spoken.map((e) => (e.event === 'audio' ? `audio:${e.data.text}` : e.text))).toEqual([
      'audio:Happy to help.',
      'Happy to help.',
      'audio:What are you looking for?',
      'What are you looking for?',
      'audio:We have lots of choice.',
      'We have lots of choice.',
    ]);
    // The agent knew the turn was spoken, and the call is the chat's conversation.
    expect(systems.some((s) => s.includes('This is a voice call'))).toBe(true);
    const messages = await prisma.message.findMany({
      where: { conversationId: chat.conversationId },
      orderBy: { createdAt: 'asc' },
    });
    expect(messages.map((m) => m.role)).toEqual(['USER', 'ASSISTANT']);
    phone.emit('hangup');
    expect(await phone.closed).toBe(1000);
  });

  it("doesn't answer its own voice coming back through the microphone", async () => {
    const chat = await startChat();
    const phone = await call(chat.sessionToken);
    await phone.until((e) => e.event === 'ready');
    phone.say('Hi, I need a car');
    await phone.until((e) => e.event === 'audio.end');
    // The speakers' sound picked up by the microphone: the reply, as heard.
    phone.say('Happy to help. What are you looking for? We have lots of choice.');
    expect(await phone.until((e) => e.event === 'nothing-heard')).toBeDefined();
    const roles = async () =>
      (
        await prisma.message.findMany({
          where: { conversationId: chat.conversationId },
          orderBy: { createdAt: 'asc' },
        })
      ).map((m) => m.role);
    expect(await roles()).toEqual(['USER', 'ASSISTANT']);
    // The customer's own answer, even reusing the reply's words, is heard.
    phone.say('I am looking for lots of choice in SUVs');
    await phone.until((e) => e.event === 'heard' && e.data.content.includes('SUVs'));
    expect(await roles()).toEqual(['USER', 'ASSISTANT', 'USER']);
    phone.ws.close();
  });

  it('keeps listening when nothing was said, without storing anything', async () => {
    const chat = await startChat();
    const phone = await call(chat.sessionToken);
    await phone.until((e) => e.event === 'ready');
    phone.say('   ');
    expect(await phone.until((e) => e.event === 'nothing-heard')).toBeDefined();
    expect(await prisma.message.count({ where: { conversationId: chat.conversationId } })).toBe(0);
    phone.ws.close();
  });

  it('lets the browser read a reply no voice speaks (French with Groq alone)', async () => {
    const chat = await startChat('fr-CA');
    const phone = await call(chat.sessionToken);
    await phone.until((e) => e.event === 'ready');
    phone.say('Bonjour, je cherche un VUS');
    expect(await phone.until((e) => e.event === 'reply')).toMatchObject({
      data: {
        message: { content: 'Bonjour! Comment puis-je vous aider?' },
        speech: 'browser',
        locale: 'fr-CA',
      },
    });
    expect(phone.events.some((e) => e.event === 'audio')).toBe(false);
    phone.ws.close();
  });

  it('hands the rest to the browser when the voice fails mid-reply', async () => {
    const chat = await startChat();
    const phone = await call(chat.sessionToken);
    await phone.until((e) => e.event === 'ready');
    failAfter = 1;
    try {
      phone.say('Hello there');
      expect(await phone.until((e) => e.event === 'audio.end')).toMatchObject({
        data: { rest: 'What are you looking for? We have lots of choice.' },
      });
      expect(phone.events.filter((e) => e.event === 'audio')).toHaveLength(1);
    } finally {
      failAfter = undefined;
      phone.ws.close();
    }
  });

  it('stops speaking when the customer talks over the reply', async () => {
    const chat = await startChat();
    const phone = await call(chat.sessionToken);
    await phone.until((e) => e.event === 'ready');
    let release!: () => void;
    hold = new Promise((resolve) => (release = resolve));
    try {
      phone.say('Hello');
      await phone.until((e) => e.event === 'audio');
      phone.emit('interrupt');
      await new Promise((resolve) => setTimeout(resolve, 100));
      release();
      await new Promise((resolve) => setTimeout(resolve, 200));
      expect(phone.events.filter((e) => e.event === 'audio')).toHaveLength(1);
      expect(phone.events.some((e) => e.event === 'audio.end')).toBe(false);
    } finally {
      hold = undefined;
      phone.ws.close();
    }
  });

  it('refuses a bad session, an unknown audio type, and a dealership without a speech key', async () => {
    const invalid = await call('not-a-token');
    expect(await invalid.until((e) => e.event === 'error')).toMatchObject({
      data: { code: 'CHAT_SESSION_INVALID' },
    });
    expect(await invalid.closed).toBe(4401);

    const chat = await startChat();
    const wrongType = await call(chat.sessionToken, 'video/mp4');
    expect(await wrongType.until((e) => e.event === 'error')).toMatchObject({
      data: { code: 'VALIDATION_FAILED' },
    });
    wrongType.ws.close();

    ai.apiKey = undefined;
    const noKey = await call(chat.sessionToken);
    expect(await noKey.until((e) => e.event === 'error')).toMatchObject({
      data: { code: 'VOICE_UNAVAILABLE' },
    });
    expect(await noKey.closed).toBe(4403);
    ai.apiKey = 'gsk-test';

    // Audio before signing in is refused.
    const early = new WebSocket(`${baseWs}/chat/voice`);
    const first = new Promise<string>((resolve) =>
      early.once('message', (raw) => resolve(String(raw))),
    );
    await new Promise((resolve) => early.once('open', resolve));
    early.send(Buffer.from('hello'), { binary: true });
    expect(JSON.parse(await first)).toEqual({
      event: 'error',
      data: { code: 'CHAT_SESSION_INVALID' },
    });
    early.close();
  });
});
