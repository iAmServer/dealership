import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './app.js';
import {
  accessTokenFor,
  cleanup,
  createDealership,
  createUser,
  TEST_PASSWORD,
  testPrisma,
  testRunId,
} from './fixtures.js';

const prisma = testPrisma();
const runId = testRunId();
const A = `test-s83-a-${runId}`;
const B = `test-s83-b-${runId}`;
const widgetKey = `wk_test_s83_${runId}`;
const email = (who: string) => `${who}-${runId}@s83-test.example.com`;

let app: INestApplication;
const tokens = new Map<string, string>();
const ids = new Map<string, string>();
const http = () => request(app.getHttpServer());
const as = (who: string, method: 'get' | 'post' | 'patch' | 'put', path: string) =>
  http()
    [method](path)
    .set('Authorization', `Bearer ${tokens.get(who)}`);

beforeAll(async () => {
  await createDealership(prisma, A);
  await createDealership(prisma, B);
  await prisma.chatWidget.create({ data: { dealershipId: A, key: widgetKey } });
  for (const [who, role, dealershipId] of [
    ['admin', 'DEALERSHIP_ADMIN', A],
    ['agent', 'SALES_AGENT', A],
    ['other', 'DEALERSHIP_ADMIN', B],
  ] as const)
    ids.set(who, await createUser(prisma, { email: email(who), role, dealershipId }));
  app = await createTestApp();
  for (const who of ['admin', 'agent', 'other'])
    tokens.set(who, await accessTokenFor(app, email(who)));
});

afterAll(async () => {
  await app?.close();
  await prisma.aIRun.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await prisma.conversation.deleteMany({ where: { dealershipId: { in: [A, B] } } });
  await cleanup(prisma, [A, B], [email('new')]);
  await prisma.$disconnect();
});

describe('Settings → Users (integration — needs PostgreSQL)', () => {
  it('creates staff, refuses duplicates, and never returns the password', async () => {
    const body = {
      email: email('new'),
      firstName: 'Nadia',
      lastName: 'Roy',
      role: 'SERVICE_ADVISOR',
      locale: 'fr-CA',
      password: 'a-long-first-password',
    };
    await as('agent', 'post', '/users').send(body).expect(403);
    const created = await as('admin', 'post', '/users').send(body).expect(201);
    expect(created.body).toMatchObject({
      role: 'SERVICE_ADVISOR',
      isActive: true,
      dealershipId: A,
    });
    expect(JSON.stringify(created.body)).not.toMatch(/password/i);
    await as('admin', 'post', '/users').send(body).expect(409);
    await as('admin', 'post', '/users')
      .send({ ...body, email: email('x'), role: 'SUPER_ADMIN' })
      .expect(400);
    const audit = await prisma.auditLog.findFirstOrThrow({
      where: { dealershipId: A, action: 'user.created' },
    });
    expect(JSON.stringify(audit.changes)).not.toContain('a-long-first-password');
    ids.set('new', created.body.id);
  });

  it("changes roles and deactivates others, but never the admin's own role or account", async () => {
    await as('admin', 'patch', `/users/${ids.get('new')}`)
      .send({ role: 'SERVICE_MANAGER' })
      .expect(200);
    await as('admin', 'patch', `/users/${ids.get('admin')}`)
      .send({ isActive: false })
      .expect(400);
    await as('admin', 'patch', `/users/${ids.get('admin')}`)
      .send({ role: 'SALES_AGENT' })
      .expect(400);
    await as('other', 'patch', `/users/${ids.get('new')}`)
      .send({ isActive: false })
      .expect(404);
    await as('admin', 'patch', `/users/${ids.get('new')}`)
      .send({ isActive: false })
      .expect(200);
    await http()
      .post('/auth/login')
      .send({ email: email('new'), password: TEST_PASSWORD })
      .expect(401);
  });
});

describe('Settings → Escalation and Integrations (integration — needs PostgreSQL)', () => {
  it('assigns a handoff to the department contact', async () => {
    await as('admin', 'put', '/escalation/settings')
      .send({ assignees: { RECEPTION: ids.get('other') } })
      .expect(400);
    const saved = await as('admin', 'put', '/escalation/settings')
      .send({ assignees: { RECEPTION: ids.get('agent'), SALES: null } })
      .expect(200);
    expect(saved.body).toEqual({ assignees: { RECEPTION: ids.get('agent') } });

    // Without an AI key the assistant hands every chat to reception.
    const session = (await http().post('/chat/sessions').send({ widgetKey }).expect(201)).body;
    await http()
      .post('/chat/messages')
      .set('X-Chat-Session', session.sessionToken)
      .send({ content: 'Hello?' })
      .expect(201);
    const conversation = await prisma.conversation.findUniqueOrThrow({
      where: { id: session.conversationId },
    });
    expect(conversation).toMatchObject({
      status: 'AWAITING_HUMAN',
      assignedUserId: ids.get('agent'),
    });
  });

  it('reports the integrations, with Merlin and Serti marked as simulated', async () => {
    const { body } = await as('admin', 'get', '/integrations').expect(200);
    expect(body.connections.CRM).toMatchObject({ provider: 'MOCK', status: 'NOT_TESTED' });
    const simulated = body.providers.filter((p: { simulated?: boolean }) => p.simulated);
    expect(simulated.map((p: { id: string }) => p.id)).toEqual(['MERLIN', 'SERTI']);
    await as('agent', 'get', '/integrations').expect(403);
  });
});

describe('Analytics and AI Activity (integration — needs PostgreSQL)', () => {
  it('lists runs with their tool calls, scoped to the dealership', async () => {
    const run = await prisma.aIRun.create({
      data: {
        dealershipId: A,
        agent: 'SALES',
        model: 'openai:gpt-4.1-mini',
        status: 'SUCCEEDED',
        latencyMs: 820,
        totalTokens: 300,
      },
    });
    await prisma.toolCall.create({
      data: {
        dealershipId: A,
        aiRunId: run.id,
        tool: 'searchInventory',
        arguments: { model: 'Rogue' },
        status: 'SUCCEEDED',
        durationMs: 40,
      },
    });
    const list = await as('admin', 'get', '/ai/runs?agent=SALES').expect(200);
    expect(list.body.items).toEqual([
      expect.objectContaining({ id: run.id, toolCallCount: 1, latencyMs: 820 }),
    ]);
    const detail = await as('admin', 'get', `/ai/runs/${run.id}`).expect(200);
    expect(detail.body.toolCalls).toEqual([
      expect.objectContaining({ tool: 'searchInventory', arguments: { model: 'Rogue' } }),
    ]);
    await as('other', 'get', `/ai/runs/${run.id}`).expect(404);
  });
  it('reports live counts and a daily series, for analytics:read only', async () => {
    await as('agent', 'get', '/analytics/overview').expect(403);
    const { body } = await as('admin', 'get', '/analytics/overview?days=7').expect(200);
    expect(body.daily).toHaveLength(7);
    expect(body.current.pendingHandoffs).toBeGreaterThanOrEqual(1);
    expect(body.period).toMatchObject({ days: 7, conversations: expect.any(Number) });
    expect(body.period.conversations).toBeGreaterThanOrEqual(1);
    // The run recorded by the previous test counts today.
    expect(body.daily.at(-1)).toMatchObject({ aiRuns: 1, totalTokens: 300 });
    // Billing: tokens per provider; this dealership has no key of its own.
    expect(body.usageByProvider).toEqual([
      { provider: 'openai', runs: 1, totalTokens: 300, dealershipKey: false },
    ]);
  });
});
