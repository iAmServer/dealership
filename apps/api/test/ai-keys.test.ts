import { ScriptedChatModel, type AIProviderKeys, type ScriptedCall } from '@dealership/ai';
import {
  apiEnvSchema,
  EnvKeyring,
  parseEnv,
  SecretBox,
  type ApiEnv,
} from '@dealership/config/node';
import type { AIKeyCheck, AIModelSettings, AIProvider } from '@dealership/types';
import { HumanMessage } from '@langchain/core/messages';
import { MemorySaver } from '@langchain/langgraph';
import type { INestApplication } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AIKeysService } from '../src/ai/ai-keys.service.js';
import { AI_KEY_VERIFIER, CHAT_MODEL_FACTORY, CHECKPOINTER } from '../src/ai/ai.tokens.js';
import { CHAT_LIMITS, DEFAULT_CHAT_LIMITS } from '../src/chat/chat.tokens.js';
import { API_ENV } from '../src/config/api-env.js';
import type { PrismaService } from '../src/prisma/prisma.service.js';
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
const A = `test-keys-a-${runId}`;
const B = `test-keys-b-${runId}`;
const email = (who: string) => `${who}-${runId}@keys-test.example.com`;
const widgetKey = `wk_test_keys_${runId}`;

const k1 = randomBytes(32).toString('base64');
const SECRET = `sk-ant-dealer-a-${runId}-9f3c`;
const BAD = `sk-bad-${runId}-0000`;
const REVOKED = `sk-revoked-${runId}-7777`;
const PLATFORM_OPENAI = `sk-platform-${runId}`;

const env = (overrides: Record<string, string> = {}): ApiEnv =>
  parseEnv(apiEnvSchema, {
    ...process.env,
    OPENAI_API_KEY: PLATFORM_OPENAI,
    ANTHROPIC_API_KEY: '',
    SECRETS_MASTER_KEYS: `k1:${k1}`,
    ...overrides,
  });

/** The provider's verdict on a key, by its prefix. */
const verifier = async (_provider: AIProvider, apiKey: string): Promise<AIKeyCheck> =>
  apiKey.startsWith('sk-bad') ? 'INVALID' : apiKey.startsWith('sk-down') ? 'UNREACHABLE' : 'VALID';

/** Which key each built model got; a revoked key's model answers 401. */
const builtWith: string[] = [];
const lastHuman = (call: ScriptedCall) =>
  String([...call.messages].reverse().find((m) => m instanceof HumanMessage)?.content ?? '');
const answering = new ScriptedChatModel((call) => {
  if (call.system.startsWith('Classify')) return 'RECEPTION';
  if (call.system.startsWith('Triage')) return '{"topic": "OTHER"}';
  return `Answer to: ${lastHuman(call)}`;
});
const rejecting = new ScriptedChatModel(() => {
  throw Object.assign(new Error('Incorrect API key provided'), { status: 401 });
});
const factory = (settings: AIModelSettings, keys: AIProviderKeys) => {
  const key = keys[settings.provider];
  builtWith.push(`${settings.provider}=${key}`);
  return key === REVOKED ? rejecting : answering;
};

/** Everything the process writes while `work` runs, to prove keys never reach logs. */
async function captureOutput(work: () => Promise<unknown>): Promise<string> {
  const chunks: string[] = [];
  const original = [process.stdout.write, process.stderr.write] as const;
  const capture = (chunk: unknown) => (chunks.push(String(chunk)), true);
  process.stdout.write = capture as typeof process.stdout.write;
  process.stderr.write = capture as typeof process.stderr.write;
  try {
    await work();
  } finally {
    [process.stdout.write, process.stderr.write] = original;
  }
  return chunks.join('');
}

let app: INestApplication;
const tokens = new Map<string, string>();
const http = () => request(app.getHttpServer());
const as = (who: string) => ({ Authorization: `Bearer ${tokens.get(who)}` });

beforeAll(async () => {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  await createUser(prisma, { email: email('admin'), role: 'DEALERSHIP_ADMIN', dealershipId: A });
  await createUser(prisma, { email: email('manager'), role: 'SALES_MANAGER', dealershipId: A });
  await createUser(prisma, { email: email('admin-b'), role: 'DEALERSHIP_ADMIN', dealershipId: B });
  await prisma.chatWidget.create({ data: { dealershipId: A, key: widgetKey } });
  app = await createTestApp((builder) =>
    builder
      .overrideProvider(API_ENV)
      .useValue(env())
      .overrideProvider(AI_KEY_VERIFIER)
      .useValue(verifier)
      .overrideProvider(CHAT_MODEL_FACTORY)
      .useValue(factory)
      .overrideProvider(CHECKPOINTER)
      .useValue(new MemorySaver())
      .overrideProvider(CHAT_LIMITS)
      .useValue({ ...DEFAULT_CHAT_LIMITS, keyPrefix: `test-${runId}:ratelimit` }),
  );
  for (const who of ['admin', 'manager', 'admin-b'])
    tokens.set(who, await accessTokenFor(app, email(who)));
});

afterAll(async () => {
  await app?.close();
  await prisma.aIRun.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await prisma.conversation.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await prisma.aISettings.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await cleanup(prisma, [A, B], []);
  await prisma.$disconnect();
});

describe('dealership API keys (integration — needs PostgreSQL and Redis)', () => {
  it('stores a key sealed, shows only its last 4, and uses it instead of the platform', async () => {
    const saved = await http()
      .put('/ai/keys/anthropic')
      .set(as('admin'))
      .send({ apiKey: SECRET })
      .expect(200);
    expect(saved.body).toMatchObject({ provider: 'anthropic', last4: '9f3c', status: 'ACTIVE' });
    expect(saved.body.lastVerifiedAt).toBeTruthy();
    expect(JSON.stringify(saved.body)).not.toContain(SECRET);

    const row = await prisma.dealershipAIKey.findUniqueOrThrow({
      where: { dealershipId_provider: { dealershipId: A, provider: 'anthropic' } },
    });
    expect(row).toMatchObject({ keyId: 'k1', last4: '9f3c' });
    expect(row.ciphertext).not.toContain(SECRET);

    const list = await http().get('/ai/keys').set(as('admin')).expect(200);
    expect(list.body).toEqual({
      keys: [expect.objectContaining({ provider: 'anthropic', last4: '9f3c' })],
      canStoreKeys: true,
      platformKeysAllowed: true,
    });
    expect(JSON.stringify(list.body)).not.toContain(SECRET);

    const settings = await http().get('/ai/settings').set(as('admin')).expect(200);
    const providers = Object.fromEntries(
      settings.body.providers.map((p: { id: string; keySource?: string }) => [p.id, p.keySource]),
    );
    expect(providers).toMatchObject({ anthropic: 'DEALERSHIP', openai: 'PLATFORM' });
    expect(providers.groq).toBeUndefined();
  });

  it('never puts the key in audit entries, errors or logs', async () => {
    const output = await captureOutput(async () => {
      const rejected = await http()
        .put('/ai/keys/openai')
        .set(as('admin'))
        .send({ apiKey: BAD })
        .expect(400);
      expect(rejected.body.code).toBe('AI_KEY_INVALID');
      expect(JSON.stringify(rejected.body)).not.toContain(BAD);
      const malformed = await http()
        .put('/ai/keys/openai')
        .set(as('admin'))
        .send({ apiKey: `${BAD} with spaces` })
        .expect(400);
      expect(JSON.stringify(malformed.body)).not.toContain(BAD);
      // The provider couldn't be reached: kept, but unverified.
      const unverified = await http()
        .put('/ai/keys/mistral')
        .set(as('admin'))
        .send({ apiKey: `sk-down-${runId}-5555` })
        .expect(200);
      expect(unverified.body).toMatchObject({ status: 'UNVERIFIED', last4: '5555' });
      expect(unverified.body.lastVerifiedAt).toBeUndefined();
    });
    expect(output).not.toContain(BAD);
    expect(output).not.toContain(SECRET);

    const audit = await prisma.auditLog.findMany({
      where: { dealershipId: A, action: 'ai_key.saved' },
    });
    expect(audit.map((entry) => entry.entityId).sort()).toEqual(['anthropic', 'mistral']);
    for (const entry of audit) {
      expect(entry.changes).toEqual({ apiKey: '[REDACTED]' });
      expect(JSON.stringify(entry)).not.toContain('sk-');
    }
  });

  it("keeps each dealership's keys to itself", async () => {
    const keys = app.get(AIKeysService);
    expect((await keys.keysFor(A)).anthropic).toBe(SECRET);
    expect((await keys.keysFor(B)).anthropic).toBeUndefined();
    expect((await http().get('/ai/keys').set(as('admin-b')).expect(200)).body.keys).toEqual([]);
    // Another dealership can't remove it: it has no such key.
    await http().delete('/ai/keys/anthropic').set(as('admin-b')).expect(404);

    // A sealed key copied to another dealership doesn't open there.
    const row = await prisma.dealershipAIKey.findUniqueOrThrow({
      where: { dealershipId_provider: { dealershipId: A, provider: 'anthropic' } },
    });
    await prisma.dealershipAIKey.create({
      data: { ...row, id: undefined, dealershipId: B, updatedById: null },
    });
    expect((await keys.keysFor(B)).anthropic).toBeUndefined();
    await prisma.dealershipAIKey.deleteMany({ where: { dealershipId: B } });
  });

  it('uses the platform key only when the platform allows it', async () => {
    const box = new SecretBox(new EnvKeyring(`k1:${k1}`));
    const service = (allow: 'true' | 'false') =>
      new AIKeysService(
        prisma as unknown as PrismaService,
        env({ ALLOW_PLATFORM_AI_KEYS: allow }),
        box,
        verifier,
      );
    expect(await service('true').sources(A)).toMatchObject({
      openai: 'PLATFORM',
      anthropic: 'DEALERSHIP',
    });
    const strict = service('false');
    expect(await strict.sources(A)).toEqual({ anthropic: 'DEALERSHIP', mistral: 'DEALERSHIP' });
    expect((await strict.keysFor(A)).openai).toBeUndefined();
    expect((await strict.keysFor(B)).openai).toBeUndefined();
  });

  it('rewraps stored keys when the master key is rotated', async () => {
    const k2 = randomBytes(32).toString('base64');
    const rotated = new AIKeysService(
      prisma as unknown as PrismaService,
      env(),
      new SecretBox(new EnvKeyring(`k1:${k1},k2:${k2}`, 'k2')),
      verifier,
    );
    await rotated.onModuleInit();
    const rows = await prisma.dealershipAIKey.findMany({ where: { dealershipId: A } });
    expect(rows.map((row) => row.keyId)).toEqual(['k2', 'k2']);
    // Only k2 is needed from now on.
    const retired = new AIKeysService(
      prisma as unknown as PrismaService,
      env(),
      new SecretBox(new EnvKeyring(`k2:${k2}`)),
      verifier,
    );
    expect((await retired.keysFor(A)).anthropic).toBe(SECRET);
    // Put the rows back on k1 for the app under test.
    await new AIKeysService(
      prisma as unknown as PrismaService,
      env(),
      new SecretBox(new EnvKeyring(`k1:${k1},k2:${k2}`, 'k1')),
      verifier,
    ).onModuleInit();
  });

  it('switches to the backup when the dealership key is revoked, then stops using it', async () => {
    await http().put('/ai/keys/openai').set(as('admin')).send({ apiKey: REVOKED }).expect(200);
    await http()
      .patch('/ai/settings')
      .set(as('admin'))
      .send({ provider: 'openai', backup: { provider: 'anthropic', model: 'claude-haiku-4-5' } })
      .expect(200);
    const session = await http()
      .post('/chat/sessions')
      .send({ widgetKey, locale: 'en' })
      .expect(201);
    const say = (content: string) =>
      http()
        .post('/chat/messages')
        .set('X-Chat-Session', session.body.sessionToken)
        .send({ content })
        .expect(201);

    builtWith.length = 0;
    const first = await say('Hello there');
    expect(first.body).toMatchObject({
      reply: { content: 'Answer to: Hello there' },
      handedOff: false,
    });
    expect(builtWith).toContain(`openai=${REVOKED}`);
    expect(builtWith).toContain(`anthropic=${SECRET}`);
    const run = await prisma.aIRun.findFirstOrThrow({
      where: { conversationId: session.body.conversationId },
      include: { events: { where: { type: 'model.fallback' } } },
    });
    expect(run.model).toBe('anthropic:claude-haiku-4-5');
    expect(run.events[0]?.payload).toMatchObject({ reason: 'KEY_REJECTED' });
    const revoked = await http().get('/ai/keys').set(as('admin')).expect(200);
    expect(revoked.body.keys).toContainEqual(
      expect.objectContaining({ provider: 'openai', status: 'INVALID' }),
    );

    // Next turn: the revoked key is no longer used; the platform's applies (allowed here).
    builtWith.length = 0;
    await say('Still there?');
    expect(builtWith).toContain(`openai=${PLATFORM_OPENAI}`);
    expect(builtWith).not.toContain(`openai=${REVOKED}`);
  });

  it('removes a key with an audit entry, and is for dealership admins only', async () => {
    await http().delete('/ai/keys/mistral').set(as('admin')).expect(204);
    await http().delete('/ai/keys/mistral').set(as('admin')).expect(404);
    expect(
      await prisma.auditLog.findFirst({
        where: { dealershipId: A, action: 'ai_key.removed', entityId: 'mistral' },
      }),
    ).not.toBeNull();
    await http().get('/ai/keys').set(as('manager')).expect(403);
    await http().put('/ai/keys/openai').set(as('manager')).send({ apiKey: SECRET }).expect(403);
    await http().put('/ai/keys/some-llm').set(as('admin')).send({ apiKey: SECRET }).expect(400);
  });
});
