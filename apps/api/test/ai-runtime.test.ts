import { apiEnvSchema, parseEnv } from '@dealership/config/node';
import { createAIRunRecorder } from '@dealership/database';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AISettingsService } from '../src/ai/ai-settings.service.js';
import { API_ENV } from '../src/config/api-env.js';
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
const A = `test-ai-a-${runId}`;
const B = `test-ai-b-${runId}`;
const email = (who: string) => `${who}-${runId}@ai-test.example.com`;

let app: INestApplication;
const tokens = new Map<string, string>();
const call = (method: 'get' | 'patch', who = 'admin') =>
  request(app.getHttpServer())
    [method]('/ai/settings')
    .set('Authorization', `Bearer ${tokens.get(who)}`);

beforeAll(async () => {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  await createUser(prisma, { email: email('admin'), role: 'DEALERSHIP_ADMIN', dealershipId: A });
  await createUser(prisma, { email: email('manager'), role: 'SALES_MANAGER', dealershipId: A });
  await createUser(prisma, { email: email('admin-b'), role: 'DEALERSHIP_ADMIN', dealershipId: B });
  // Anthropic and OpenAI have platform keys here; Groq, Google and Mistral don't.
  app = await createTestApp((builder) =>
    builder.overrideProvider(API_ENV).useValue(
      parseEnv(apiEnvSchema, {
        ...process.env,
        OPENAI_API_KEY: 'sk-test',
        ANTHROPIC_API_KEY: 'sk-ant-test',
        GROQ_API_KEY: '',
      }),
    ),
  );
  for (const who of ['admin', 'manager', 'admin-b'])
    tokens.set(who, await accessTokenFor(app, email(who)));
});

afterAll(async () => {
  await app?.close();
  await prisma.aIRun.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await prisma.aISettings.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await cleanup(prisma, [A, B], []);
  await prisma.$disconnect();
});

describe('AI settings (integration — needs PostgreSQL)', () => {
  it('starts from the platform defaults and lists providers with their availability', async () => {
    const { body } = await call('get').expect(200);
    expect(body).toMatchObject({
      isDefault: true,
      settings: {
        provider: 'openai',
        model: 'gpt-4.1-mini',
        temperature: 0.2,
        maxOutputTokens: 800,
      },
    });
    expect(
      Object.fromEntries(
        body.providers.map((p: { id: string; configured: boolean }) => [p.id, p.configured]),
      ),
    ).toEqual({ openai: true, anthropic: true, groq: false, google: false, mistral: false });
    // OpenAI, Anthropic and Groq are the main providers.
    expect(
      body.providers.filter((p: { main: boolean }) => p.main).map((p: { id: string }) => p.id),
    ).toEqual(['openai', 'anthropic', 'groq']);
    expect(body.singleModel).toBe(false);
    expect(body.models).toContainEqual(
      expect.objectContaining({
        provider: 'anthropic',
        id: 'claude-sonnet-5-5',
        supportsTemperature: false,
      }),
    );
  });

  it('switches a dealership to Claude, using the provider default model unless one is given', async () => {
    const switched = await call('patch').send({ provider: 'anthropic' }).expect(200);
    expect(switched.body).toMatchObject({
      isDefault: false,
      settings: { provider: 'anthropic', model: 'claude-opus-5-5' },
    });
    const chosen = await call('patch')
      .send({ model: 'claude-haiku-4-5', temperature: 0.4 })
      .expect(200);
    expect(chosen.body.settings).toEqual({
      provider: 'anthropic',
      model: 'claude-haiku-4-5',
      temperature: 0.4,
      maxOutputTokens: 800,
    });
    // Another dealership keeps its own settings.
    expect((await call('get', 'admin-b').expect(200)).body.settings.provider).toBe('openai');
    expect(
      await prisma.auditLog.count({ where: { dealershipId: A, action: 'ai_settings.updated' } }),
    ).toBe(2);
  });

  it('refuses providers without a platform key, models of another provider, and bad values', async () => {
    const unavailable = await call('patch').send({ provider: 'groq' }).expect(400);
    expect(unavailable.body.code).toBe('AI_PROVIDER_UNAVAILABLE');
    const mismatch = await call('patch')
      .send({ provider: 'openai', model: 'claude-opus-5-5' })
      .expect(400);
    expect(mismatch.body).toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'model' }],
    });
    await call('patch').send({ provider: 'some-llm' }).expect(400);
    await call('patch').send({ temperature: 2 }).expect(400);
    await call('patch').send({}).expect(400);
    // Nothing above changed the stored settings.
    expect((await call('get').expect(200)).body.settings.model).toBe('claude-haiku-4-5');
  });

  it('gives agents their own model, validates each override, and clears one with null', async () => {
    expect((await call('get').expect(200)).body.agentModels).toEqual({});
    const saved = await call('patch')
      .send({
        agentModels: {
          SALES: { provider: 'anthropic', model: 'claude-opus-5-5' },
          SERVICE: { provider: 'openai', model: 'gpt-4.1-mini' },
        },
      })
      .expect(200);
    expect(saved.body.agentModels).toEqual({
      SALES: { provider: 'anthropic', model: 'claude-opus-5-5' },
      SERVICE: { provider: 'openai', model: 'gpt-4.1-mini' },
    });
    // The default model is untouched.
    expect(saved.body.settings.model).toBe('claude-haiku-4-5');

    const unavailable = await call('patch')
      .send({ agentModels: { RECEPTION: { provider: 'groq', model: 'openai/gpt-oss-20b' } } })
      .expect(400);
    expect(unavailable.body.code).toBe('AI_PROVIDER_UNAVAILABLE');
    const mismatch = await call('patch')
      .send({ agentModels: { RECEPTION: { provider: 'openai', model: 'claude-opus-5-5' } } })
      .expect(400);
    expect(mismatch.body.details).toEqual([
      expect.objectContaining({ path: 'agentModels.RECEPTION.model' }),
    ]);
    await call('patch')
      .send({ agentModels: { BILLING: { provider: 'openai', model: 'gpt-4.1-mini' } } })
      .expect(400);

    const cleared = await call('patch')
      .send({ agentModels: { SERVICE: null } })
      .expect(200);
    expect(cleared.body.agentModels).toEqual({
      SALES: { provider: 'anthropic', model: 'claude-opus-5-5' },
    });
    expect((await call('get', 'admin-b').expect(200)).body.agentModels).toEqual({});
  });

  it('uses one model for every agent, keeping per-agent choices for when it is turned off', async () => {
    const service = app.get(AISettingsService);
    const sales = { provider: 'anthropic', model: 'claude-opus-5-5' };
    await call('patch')
      .send({ agentModels: { SALES: sales } })
      .expect(200);
    expect((await service.resolveModels(A)).agents.SALES).toMatchObject(sales);

    const single = await call('patch').send({ singleModel: true }).expect(200);
    expect(single.body).toMatchObject({ singleModel: true, agentModels: { SALES: sales } });
    const models = await service.resolveModels(A);
    for (const agent of Object.values(models.agents))
      expect(agent).toMatchObject({
        provider: single.body.settings.provider,
        model: single.body.settings.model,
      });

    await call('patch').send({ singleModel: false }).expect(200);
    expect((await service.resolveModels(A)).agents.SALES).toMatchObject(sales);
    await call('patch').send({ singleModel: 'yes' }).expect(400);

    // The mode can change while the default model's provider has no key.
    await prisma.aISettings.create({
      data: {
        dealershipId: B,
        provider: 'groq',
        model: 'openai/gpt-oss-120b',
        temperature: 0.2,
        maxOutputTokens: 800,
      },
    });
    await call('patch', 'admin-b').send({ singleModel: true }).expect(200);
  });

  it('sets a backup model from another usable provider, and removes it with null', async () => {
    expect((await call('get').expect(200)).body.backup).toBeNull();
    // The default is Claude here, so the backup is OpenAI.
    const saved = await call('patch')
      .send({ backup: { provider: 'openai', model: 'gpt-4.1-mini' } })
      .expect(200);
    expect(saved.body.backup).toEqual({ provider: 'openai', model: 'gpt-4.1-mini' });

    const same = await call('patch')
      .send({ backup: { provider: 'anthropic', model: 'claude-opus-5-5' } })
      .expect(400);
    expect(same.body.details).toEqual([expect.objectContaining({ path: 'backup.provider' })]);
    const unavailable = await call('patch')
      .send({ backup: { provider: 'groq', model: 'openai/gpt-oss-20b' } })
      .expect(400);
    expect(unavailable.body.code).toBe('AI_PROVIDER_UNAVAILABLE');
    const mismatch = await call('patch')
      .send({ backup: { provider: 'openai', model: 'claude-opus-5-5' } })
      .expect(400);
    expect(mismatch.body.details).toEqual([expect.objectContaining({ path: 'backup.model' })]);
    expect((await call('get').expect(200)).body.backup).toEqual({
      provider: 'openai',
      model: 'gpt-4.1-mini',
    });

    expect((await call('patch').send({ backup: null }).expect(200)).body.backup).toBeNull();
  });

  it('is for dealership admins only', async () => {
    await call('get', 'manager').expect(403);
    await call('patch', 'manager').send({ temperature: 0 }).expect(403);
  });
});

describe('AI run recorder (integration — needs PostgreSQL)', () => {
  it('stores a run with events (secrets redacted), usage, latency and status', async () => {
    const recorder = createAIRunRecorder(prisma);
    const run = await recorder.start({
      dealershipId: A,
      agent: 'RECEPTION',
      model: 'gpt-4.1-mini',
      promptVersion: 'assistant.base@v1',
    });
    await run.event('tool.called', { tool: 'lookupCustomer', apiKey: 'sk-live', phone: '+1506' });
    await run.finish({
      status: 'SUCCEEDED',
      latencyMs: 812,
      usage: { promptTokens: 300, completionTokens: 40, totalTokens: 340 },
    });

    const stored = await prisma.aIRun.findUniqueOrThrow({
      where: { id: run.id },
      include: { events: true },
    });
    expect(stored).toMatchObject({
      dealershipId: A,
      status: 'SUCCEEDED',
      promptVersion: 'assistant.base@v1',
      latencyMs: 812,
      totalTokens: 340,
    });
    expect(stored.completedAt).not.toBeNull();
    expect(stored.events[0]).toMatchObject({
      dealershipId: A,
      type: 'tool.called',
      payload: { tool: 'lookupCustomer', apiKey: '[REDACTED]', phone: '+1506' },
    });
  });

  it('records failures with a bounded error message', async () => {
    const run = await createAIRunRecorder(prisma).start({
      dealershipId: B,
      agent: 'SALES',
      model: 'gpt-4.1-mini',
    });
    await run.finish({ status: 'FAILED', latencyMs: 5, errorMessage: 'x'.repeat(5000) });
    const stored = await prisma.aIRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(stored).toMatchObject({ status: 'FAILED', dealershipId: B });
    expect(stored.errorMessage).toHaveLength(1000);
  });
});
