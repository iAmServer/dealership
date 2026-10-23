import { apiEnvSchema, parseEnv, type AIConfig } from '@dealership/config/node';
import { createAIRunRecorder } from '@dealership/database';
import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AI_CONFIG } from '../src/ai/ai.tokens.js';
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
let token: string;

beforeAll(async () => {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  await createUser(prisma, { email: email('admin'), role: 'DEALERSHIP_ADMIN', dealershipId: A });
  app = await createTestApp((builder) =>
    builder.overrideProvider(API_ENV).useValue(
      parseEnv(apiEnvSchema, {
        ...process.env,
        GROQ_API_KEY: 'gsk-test',
        AI_MODEL_MODE: 'multi',
        AI_MODEL_SALES: 'openai/gpt-oss-20b',
        AI_BACKUP_MODEL: 'openai/gpt-oss-20b',
      }),
    ),
  );
  token = await accessTokenFor(app, email('admin'));
});

afterAll(async () => {
  await app?.close();
  await prisma.aIRun.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await cleanup(prisma, [A, B], []);
  await prisma.$disconnect();
});

describe('AI models (integration — needs PostgreSQL)', () => {
  it('come from the environment, the same for every dealership', () => {
    const { apiKey, models } = app.get<AIConfig>(AI_CONFIG);
    expect(apiKey).toBe('gsk-test');
    expect(models.agents.SALES.model).toBe('openai/gpt-oss-20b');
    expect(models.agents.SERVICE.model).toBe('openai/gpt-oss-120b');
    expect(models.backup?.model).toBe('openai/gpt-oss-20b');
  });

  it('have no dealership settings or keys to manage', async () => {
    for (const path of ['/ai/settings', '/ai/keys'])
      await request(app.getHttpServer())
        .get(path)
        .set('Authorization', `Bearer ${token}`)
        .expect(404);
  });
});

describe('AI run recorder (integration — needs PostgreSQL)', () => {
  it('stores a run with events (secrets redacted), usage, latency and status', async () => {
    const recorder = createAIRunRecorder(prisma);
    const run = await recorder.start({
      dealershipId: A,
      agent: 'RECEPTION',
      model: 'groq:openai/gpt-oss-120b',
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
      model: 'groq:openai/gpt-oss-120b',
    });
    await run.finish({ status: 'FAILED', latencyMs: 5, errorMessage: 'x'.repeat(5000) });
    const stored = await prisma.aIRun.findUniqueOrThrow({ where: { id: run.id } });
    expect(stored).toMatchObject({ status: 'FAILED', dealershipId: B });
    expect(stored.errorMessage).toHaveLength(1000);
  });
});
