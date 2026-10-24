import { SPOKEN_DISCLOSURE, VOICE_TOOLS } from '@dealership/ai';
import { aiConfigFromEnv, apiEnvSchema, parseEnv, type AIConfig } from '@dealership/config/node';
import type { Locale, VoiceCallContext, VoiceToolResponse } from '@dealership/types';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AI_CONFIG } from '../src/ai/ai.tokens.js';
import { CHAT_LIMITS, DEFAULT_CHAT_LIMITS } from '../src/chat/chat.tokens.js';
import { API_ENV } from '../src/config/api-env.js';
import { LIVEKIT, type LiveKitRooms } from '../src/voice/livekit.js';
import { createTestApp } from './app.js';
import { cleanup, createDealership, testPrisma, testRunId } from './fixtures.js';

const prisma = testPrisma();
const runId = testRunId();
const A = `test-call-a-${runId}`;
const B = `test-call-b-${runId}`;
const widgetKey = (dealership: string) => `wk_${dealership}`;
const SECRET = `voice-agent-secret-${runId}-0123456789abcdef`;
const vin = (n: number) =>
  `1N4BL4BV${runId.slice(0, 5).toUpperCase()}${String(n).padStart(4, '0')}`;
const id = (name: string) => `${name}-${runId}`;

/** Fake LiveKit: records rooms opened and closed. */
const opened: { roomName: string; metadata: string }[] = [];
const closed: string[] = [];
const livekit: LiveKitRooms = {
  url: 'wss://test.livekit.example',
  open: async (roomName, metadata) => void opened.push({ roomName, metadata }),
  participantToken: async (roomName, identity) => `token:${roomName}:${identity}`,
  close: async (roomName) => void closed.push(roomName),
};

const ai: AIConfig = {
  apiKey: 'gsk-test',
  models: aiConfigFromEnv(parseEnv(apiEnvSchema)).models,
  voiceModel: 'openai/gpt-oss-20b',
};

let app: INestApplication;

async function startChat(dealership = A, locale: Locale = 'en') {
  const { body } = await request(app.getHttpServer())
    .post('/chat/sessions')
    .send({ widgetKey: widgetKey(dealership), locale })
    .expect(201);
  return body as { sessionToken: string; conversationId: string };
}

const startCall = (token: string) =>
  request(app.getHttpServer()).post('/chat/call').set('x-chat-session', token);

const agent = (method: 'get' | 'post', path: string, secret = SECRET) =>
  request(app.getHttpServer())
    [method](`/internal/voice/calls${path}`)
    .set('Authorization', `Bearer ${secret}`);

const tool = async (callId: string, name: string, args: object): Promise<VoiceToolResponse> =>
  (await agent('post', `/${callId}/tools/${name}`).send({ arguments: args }).expect(200)).body;

beforeAll(async () => {
  for (const dealership of [A, B]) {
    await createDealership(prisma, dealership);
    await prisma.chatWidget.create({
      data: { dealershipId: dealership, key: widgetKey(dealership), mode: 'ASK' },
    });
  }
  const rogue = { make: 'Nissan', model: 'Rogue', year: 2026, condition: 'NEW' as const };
  await prisma.vehicle.createMany({
    data: [
      { ...rogue, id: id('rogue-sv'), dealershipId: A, vin: vin(1), trim: 'SV', price: 37_998 },
      { ...rogue, id: id('rogue-s'), dealershipId: A, vin: vin(2), trim: 'S', price: 33_998 },
      { ...rogue, id: id('rogue-sl'), dealershipId: A, vin: vin(3), trim: 'SL', price: 43_498 },
      {
        ...rogue,
        id: id('rogue-pl'),
        dealershipId: A,
        vin: vin(4),
        trim: 'Platinum',
        price: 46_998,
      },
      { ...rogue, id: id('b-rogue'), dealershipId: B, vin: vin(5), price: 30_000 },
    ],
  });
  await prisma.vehicle.update({ where: { id: id('rogue-sv') }, data: { floorPrice: 36_500 } });
  const env = { ...parseEnv(apiEnvSchema), VOICE_AGENT_SECRET: SECRET };
  app = await createTestApp((builder) =>
    builder
      .overrideProvider(AI_CONFIG)
      .useValue(ai)
      .overrideProvider(API_ENV)
      .useValue(env)
      .overrideProvider(LIVEKIT)
      .useValue(livekit)
      .overrideProvider(CHAT_LIMITS)
      .useValue({ ...DEFAULT_CHAT_LIMITS, keyPrefix: `test-${runId}:ratelimit` }),
  );
});

afterAll(async () => {
  await app?.close();
  for (const dealershipId of [A, B]) {
    await prisma.voiceCall.deleteMany({ where: { dealershipId } });
    await prisma.toolCall.deleteMany({ where: { dealershipId } });
    await prisma.aIRun.deleteMany({ where: { dealershipId } });
    await prisma.message.deleteMany({ where: { dealershipId } });
    await prisma.chatSession.deleteMany({ where: { dealershipId } });
    await prisma.lead.deleteMany({ where: { dealershipId } });
    await prisma.conversation.deleteMany({ where: { dealershipId } });
    await prisma.chatWidget.deleteMany({ where: { dealershipId } });
  }
  await cleanup(prisma, [A, B], []);
  await prisma.$disconnect();
});

describe('POST /chat/call (integration — needs PostgreSQL and Redis)', () => {
  it('opens a room for the call and returns a token for that room only', async () => {
    const chat = await startChat();
    const { body } = await startCall(chat.sessionToken).expect(201);
    const call = await prisma.voiceCall.findUniqueOrThrow({ where: { id: body.callId } });
    expect(call).toMatchObject({
      dealershipId: A,
      conversationId: chat.conversationId,
      status: 'ACTIVE',
    });
    expect(body).toEqual({
      callId: call.id,
      url: livekit.url,
      token: expect.stringMatching(new RegExp(`^token:${call.roomName}:visitor-`)),
      maxMinutes: 20,
    });
    // The agent is told the call's id, nothing else.
    expect(opened.at(-1)).toEqual({
      roomName: call.roomName,
      metadata: JSON.stringify({ callId: call.id }),
    });
    expect(await prisma.aIRun.findUnique({ where: { id: call.aiRunId! } })).toMatchObject({
      status: 'RUNNING',
      model: 'groq:openai/gpt-oss-20b',
      promptVersion: 'agent.voice@v1',
    });
    expect(
      await prisma.auditLog.count({ where: { action: 'voice_call.started', entityId: call.id } }),
    ).toBe(1);
    // One call at a time per chat.
    expect((await startCall(chat.sessionToken).expect(409)).body.code).toBe('CONFLICT');
  });

  it('needs a valid chat session, and is English only for now', async () => {
    expect((await startCall('nope').expect(401)).body.code).toBeDefined();
    const french = await startChat(A, 'fr-CA');
    expect((await startCall(french.sessionToken).expect(503)).body.code).toBe('VOICE_UNAVAILABLE');
  });

  it('lets the visitor hang up their own call', async () => {
    const chat = await startChat();
    const { body } = await startCall(chat.sessionToken).expect(201);
    const other = await startChat();
    await request(app.getHttpServer())
      .delete(`/chat/call/${body.callId}`)
      .set('x-chat-session', other.sessionToken)
      .expect(404);
    await request(app.getHttpServer())
      .delete(`/chat/call/${body.callId}`)
      .set('x-chat-session', chat.sessionToken)
      .expect(204);
    expect(await prisma.voiceCall.findUnique({ where: { id: body.callId } })).toMatchObject({
      status: 'ENDED',
      endReason: 'HANGUP',
    });
  });
});

describe('the voice agent’s internal API (integration — needs PostgreSQL and Redis)', () => {
  let callId: string;
  let conversationId: string;

  beforeAll(async () => {
    const chat = await startChat();
    conversationId = chat.conversationId;
    callId = (await startCall(chat.sessionToken).expect(201)).body.callId;
  });

  it('refuses requests without the agent’s secret', async () => {
    await request(app.getHttpServer()).get(`/internal/voice/calls/${callId}/context`).expect(403);
    await agent('get', `/${callId}/context`, `${SECRET}x`).expect(403);
    await agent('get', '/unknown-call/context').expect(404);
  });

  it('gives the voice prompt, the voice tools and the conversation so far', async () => {
    const context: VoiceCallContext = (await agent('get', `/${callId}/context`).expect(200)).body;
    expect(context).toMatchObject({
      callId,
      conversationId,
      promptVersion: 'agent.voice@v1',
      maxMinutes: 20,
      handedOff: false,
    });
    expect(context.instructions).toContain(`at Test ${A}, on a voice call`);
    expect(context.instructions).not.toMatch(/\{\w+\}/);
    expect(new Set(context.tools.map((t) => t.name))).toEqual(VOICE_TOOLS);
  });

  it('runs tools as the call’s dealership, with spoken summaries and voice views', async () => {
    const search = await tool(callId, 'searchInventory', { model: 'Rogue' });
    expect((search.result.data as { vehicles: unknown[] }).vehicles).toHaveLength(3);
    expect(JSON.stringify(search)).not.toContain(vin(1));
    // Another dealership's vehicle isn't there.
    expect(JSON.stringify(search)).not.toContain(id('b-rogue'));
    expect(search.speak).toMatch(/^I have the 2026 Nissan Rogue/);
    expect((await tool(callId, 'getVehicle', { vehicleId: id('b-rogue') })).result).toMatchObject({
      ok: false,
      errorCode: 'VEHICLE_NOT_FOUND',
    });

    const quote = await tool(callId, 'calculatePayment', {
      stockId: id('rogue-sv'),
      product: 'finance',
      termMonths: 84,
      creditTier: 'good',
    });
    expect(quote.speak).toContain(SPOKEN_DISCLOSURE);

    const offer = await tool(callId, 'checkOffer', { stockId: id('rogue-sv'), offerPrice: 36_000 });
    expect(offer.result.data).toMatchObject({ status: 'below_floor', lowestPrice: 37_498 });
    expect(JSON.stringify(offer)).not.toContain('36500');
    expect(offer.speak).toBe("I can't go that low. The best I can do is $37,498.");
  });

  it('refuses tools outside the voice set and tenant arguments', async () => {
    expect((await tool(callId, 'findCustomer', { email: 'a@example.com' })).result).toMatchObject({
      ok: false,
      errorCode: 'UNKNOWN_TOOL',
    });
    expect(
      (await tool(callId, 'searchInventory', { model: 'Rogue', dealershipId: B })).result,
    ).toMatchObject({ ok: false, errorCode: 'FORBIDDEN_ARGUMENT' });
  });

  it('saves contact details only after the caller agrees, and remembers who they are', async () => {
    const lead = { firstName: 'Marie', lastName: 'Leblanc', phone: '5065550111' };
    const refused = await tool(callId, 'createLead', lead);
    expect(refused.result).toMatchObject({ ok: false, errorCode: 'CONSENT_REQUIRED' });
    expect(refused.speak).toMatch(/okay for our team to contact you/);
    const saved = await tool(callId, 'createLead', { ...lead, customerAgreed: true });
    expect(saved.result.ok).toBe(true);
    const call = await prisma.voiceCall.findUniqueOrThrow({ where: { id: callId } });
    expect(call.toolContext).toMatchObject({
      customerId: expect.any(String),
      leadId: expect.any(String),
    });
    expect(
      (await prisma.conversation.findUniqueOrThrow({ where: { id: conversationId } })).customerId,
    ).toBe((call.toolContext as { customerId: string }).customerId);
    expect(await prisma.toolCall.count({ where: { aiRunId: call.aiRunId! } })).toBeGreaterThan(3);
  });

  it('saves what was said, without vocal tags', async () => {
    await agent('post', `/${callId}/turns`)
      .send({ role: 'USER', content: 'Do you have a Rogue?' })
      .expect(200, { handedOff: false, limited: false });
    await agent('post', `/${callId}/turns`)
      .send({ role: 'ASSISTANT', content: '[cheerful] We do! [warmly] Want to see it?' })
      .expect(200);
    const messages = await prisma.message.findMany({
      where: { conversationId, role: { in: ['USER', 'ASSISTANT'] } },
      orderBy: { createdAt: 'asc' },
    });
    expect(messages.map((m) => [m.role, m.content])).toEqual([
      ['USER', 'Do you have a Rogue?'],
      ['ASSISTANT', 'We do! Want to see it?'],
    ]);
    expect(messages[0]!.metadata).toEqual({ spoken: true, voiceCallId: callId });
  });

  it('hands off to a person, then ends the call', async () => {
    const handoff = await tool(callId, 'requestHumanHandoff', {
      reason: 'MANAGER_APPROVAL',
      summary: 'Wants the Rogue SV for $36,000; below what I can offer.',
    });
    expect(handoff.handedOff).toBe(true);
    expect(
      await prisma.conversation.findUniqueOrThrow({ where: { id: conversationId } }),
    ).toMatchObject({ status: 'AWAITING_HUMAN', handoffReason: 'MANAGER_APPROVAL' });
    await agent('post', `/${callId}/turns`)
      .send({ role: 'ASSISTANT', content: 'My manager will call you back shortly. Bye!' })
      .expect(200, { handedOff: true, limited: false });

    await agent('post', `/${callId}/end`).send({ reason: 'HANDOFF' }).expect(204);
    const call = await prisma.voiceCall.findUniqueOrThrow({ where: { id: callId } });
    expect(call).toMatchObject({ status: 'ENDED', endReason: 'HANDOFF' });
    expect(closed).toContain(call.roomName);
    expect(await prisma.aIRun.findUnique({ where: { id: call.aiRunId! } })).toMatchObject({
      status: 'SUCCEEDED',
    });
    // Ending twice is fine; an ended call takes no more requests.
    await agent('post', `/${callId}/end`).send({ reason: 'HANGUP' }).expect(204);
    await agent('get', `/${callId}/context`).expect(404);
    await agent('post', `/${callId}/tools/searchInventory`).send({ arguments: {} }).expect(404);
  });
});
