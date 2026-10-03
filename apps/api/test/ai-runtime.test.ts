import { createAIRunRecorder } from '@dealership/database';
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
  app = await createTestApp();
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
  it('starts from the platform defaults', async () => {
    const { body } = await call('get').expect(200);
    expect(body).toMatchObject({
      isDefault: true,
      settings: { model: 'gpt-4.1-mini', temperature: 0.2, maxOutputTokens: 800 },
    });
    expect(body.models).toContain('gpt-4o');
  });

  it('lets an admin change the model for their dealership only', async () => {
    const { body } = await call('patch').send({ model: 'gpt-4o', temperature: 0.4 }).expect(200);
    expect(body).toMatchObject({
      isDefault: false,
      settings: { model: 'gpt-4o', temperature: 0.4, maxOutputTokens: 800 },
    });
    expect((await call('get', 'admin-b').expect(200)).body.isDefault).toBe(true);
    expect(
      await prisma.auditLog.count({ where: { dealershipId: A, action: 'ai_settings.updated' } }),
    ).toBe(1);
  });

  it('rejects unknown models, bad values and other roles', async () => {
    await call('patch').send({ model: 'some-other-model' }).expect(400);
    await call('patch').send({ temperature: 2 }).expect(400);
    await call('patch').send({}).expect(400);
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
