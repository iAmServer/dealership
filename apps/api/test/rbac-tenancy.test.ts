import { hasPermission } from '@dealership/config';
import type { UserRole } from '@dealership/database';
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
const dealershipA = `test-rbac-a-${runId}`;
const dealershipB = `test-rbac-b-${runId}`;
const TENANT_ROLES: UserRole[] = [
  'DEALERSHIP_ADMIN',
  'SALES_MANAGER',
  'SALES_AGENT',
  'SERVICE_MANAGER',
  'SERVICE_ADVISOR',
  'FINANCE_USER',
];
const email = (who: string) => `${who.toLowerCase()}-${runId}@rbac-test.example.com`;
const emails = [...TENANT_ROLES.map(email), email('admin-b'), email('super')];

let app: INestApplication;
const tokens = new Map<string, string>();
const userIdsB: string[] = [];
const get = (path: string, who: string) =>
  request(app.getHttpServer())
    .get(path)
    .set('Authorization', `Bearer ${tokens.get(who)}`);

beforeAll(async () => {
  await createDealership(prisma, dealershipA);
  await createDealership(prisma, dealershipB);
  for (const role of TENANT_ROLES)
    await createUser(prisma, { email: email(role), role, dealershipId: dealershipA });
  userIdsB.push(
    await createUser(prisma, {
      email: email('admin-b'),
      role: 'DEALERSHIP_ADMIN',
      dealershipId: dealershipB,
    }),
  );
  await createUser(prisma, { email: email('super'), role: 'SUPER_ADMIN', dealershipId: null });

  app = await createTestApp();
  for (const who of [...TENANT_ROLES, 'admin-b', 'super'])
    tokens.set(who, await accessTokenFor(app, email(who)));
});

afterAll(async () => {
  await app?.close();
  await cleanup(prisma, [dealershipA, dealershipB], emails);
  await prisma.$disconnect();
});

describe('role × endpoint matrix (integration — needs PostgreSQL)', () => {
  const endpoints = [
    { path: '/dealership', permission: 'dealership:read' as const },
    { path: '/users', permission: 'users:read' as const },
  ];

  for (const role of TENANT_ROLES) {
    for (const { path, permission } of endpoints) {
      const allowed = hasPermission(role, permission);
      it(`${role} ${allowed ? 'can' : 'cannot'} GET ${path}`, async () => {
        const response = await get(path, role).expect(allowed ? 200 : 403);
        if (!allowed) expect(response.body.code).toBe('AUTH_FORBIDDEN');
      });
    }
  }

  it('records denied requests in the audit log', async () => {
    await get('/users', 'SALES_AGENT').expect(403);
    const denied = await prisma.auditLog.findFirst({
      where: { action: 'permission.denied', dealershipId: dealershipA },
      orderBy: { createdAt: 'desc' },
    });
    expect(denied?.changes).toMatchObject({ route: 'GET /users', missing: ['users:read'] });
  });
});

describe('tenant isolation (integration — needs PostgreSQL)', () => {
  it('returns the caller’s own dealership', async () => {
    const response = await get('/dealership', 'SALES_AGENT').expect(200);
    expect(response.body.id).toBe(dealershipA);
  });

  it('lists only users from the caller’s dealership', async () => {
    const response = await get('/users', 'DEALERSHIP_ADMIN').expect(200);
    const dealerships = new Set(
      response.body.map((user: { dealershipId: string }) => user.dealershipId),
    );
    expect([...dealerships]).toEqual([dealershipA]);
    expect(response.body).toHaveLength(TENANT_ROLES.length);
  });

  it('reports another dealership’s record as not found, not forbidden', async () => {
    const response = await get(`/users/${userIdsB[0]}`, 'DEALERSHIP_ADMIN').expect(404);
    expect(response.body.code).toBe('NOT_FOUND');
  });

  it('ignores the dealership header for non-super-admins', async () => {
    const response = await get('/users', 'DEALERSHIP_ADMIN')
      .set('X-Dealership-Id', dealershipB)
      .expect(200);
    expect(
      response.body.every((user: { dealershipId: string }) => user.dealershipId === dealershipA),
    ).toBe(true);
  });
});

describe('SUPER_ADMIN cross-dealership access (integration — needs PostgreSQL)', () => {
  it('must name a dealership explicitly', async () => {
    const response = await get('/users', 'super').expect(400);
    expect(response.body.code).toBe('TENANT_REQUIRED');
  });

  it('sees the named dealership, and the access is audited', async () => {
    const response = await get('/users', 'super').set('X-Dealership-Id', dealershipB).expect(200);
    expect(response.body.map((user: { id: string }) => user.id)).toEqual(userIdsB);
    const audited = await prisma.auditLog.count({
      where: { action: 'tenant.super_admin_access', dealershipId: dealershipB },
    });
    expect(audited).toBeGreaterThan(0);
  });

  it('gets 404 for a dealership that does not exist', async () => {
    await get('/users', 'super').set('X-Dealership-Id', `missing-${runId}`).expect(404);
  });
});
