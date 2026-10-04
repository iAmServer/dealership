import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './app.js';
import {
  cleanup,
  createDealership,
  createUser,
  TEST_PASSWORD as PASSWORD,
  testPrisma,
  testRunId,
} from './fixtures.js';

const prisma = testPrisma();
const runId = testRunId();
const emails = {
  active: `active-${runId}@auth-test.example.com`,
  inactive: `inactive-${runId}@auth-test.example.com`,
  throttled: `throttled-${runId}@auth-test.example.com`,
};
const dealershipId = `test-auth-${runId}`;

let app: INestApplication;
const http = () => request(app.getHttpServer());

function refreshCookieFrom(response: request.Response): string {
  const cookies = ([] as string[]).concat(response.headers['set-cookie'] ?? []);
  const cookie = cookies.find((value) => value.startsWith('refresh_token='));
  if (!cookie) throw new Error('No refresh_token cookie in response');
  return cookie.split(';')[0]!;
}

function login(email = emails.active, password = PASSWORD) {
  return http().post('/auth/login').send({ email, password });
}

beforeAll(async () => {
  await createDealership(prisma, dealershipId);
  const role = 'SALES_AGENT' as const;
  await createUser(prisma, { email: emails.active, role, dealershipId, locale: 'fr-CA' });
  await createUser(prisma, { email: emails.inactive, role, dealershipId, isActive: false });
  await createUser(prisma, { email: emails.throttled, role, dealershipId });
  app = await createTestApp();
});

afterAll(async () => {
  await app?.close();
  await cleanup(prisma, [dealershipId], Object.values(emails));
  await prisma.$disconnect();
});

describe('POST /auth/login (integration — needs PostgreSQL)', () => {
  it('returns an access token, the user, and an httpOnly refresh cookie', async () => {
    const response = await login(emails.active.toUpperCase()).expect(200);
    expect(response.body).toMatchObject({
      accessToken: expect.any(String),
      expiresIn: 900,
      user: { email: emails.active, role: 'SALES_AGENT', dealershipId, locale: 'fr-CA' },
    });
    expect(response.body.user).not.toHaveProperty('passwordHash');
    const cookie = ([] as string[]).concat(response.headers['set-cookie'] ?? []).join(';');
    expect(cookie).toMatch(/refresh_token=.+HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Strict/i);
  });

  it('gives the same answer for a wrong password, unknown email and inactive account', async () => {
    const expected = { code: 'AUTH_INVALID_CREDENTIALS', message: 'Invalid email or password' };
    await login(emails.active, 'wrong password').expect(401, expected);
    await login(`nobody-${runId}@auth-test.example.com`).expect(401, expected);
    await login(emails.inactive).expect(401, expected);
  });

  it('audits failed and successful logins without storing the password', async () => {
    await login(emails.active, 'audit-me-wrong').expect(401);
    await login().expect(200);
    const events = await prisma.auditLog.findMany({
      where: { dealershipId, action: { startsWith: 'auth.login' } },
      orderBy: { createdAt: 'desc' },
      take: 2,
    });
    expect(events.map((event) => event.action)).toEqual([
      'auth.login.succeeded',
      'auth.login.failed',
    ]);
    expect(JSON.stringify(events)).not.toContain('audit-me-wrong');
  });

  it('rejects malformed input with a validation error code', async () => {
    const response = await http().post('/auth/login').send({ email: 'not-an-email' }).expect(400);
    expect(response.body.code).toBe('VALIDATION_FAILED');
  });

  it('blocks an email after repeated failed attempts, even with the right password', async () => {
    for (let attempt = 0; attempt < 5; attempt++)
      await login(emails.throttled, 'wrong').expect(401);
    const response = await login(emails.throttled, PASSWORD).expect(429);
    expect(response.body.code).toBe('RATE_LIMITED');
    // Other accounts from the same address are unaffected.
    await login().expect(200);
  });
});

describe('protected routes (integration — needs PostgreSQL)', () => {
  it('rejects requests without a valid access token', async () => {
    await http()
      .get('/auth/me')
      .expect(401, { code: 'AUTH_UNAUTHENTICATED', message: 'Authentication required' });
    await http().get('/auth/me').set('Authorization', 'Bearer not.a.token').expect(401);
  });

  it('returns the current user for a valid access token', async () => {
    const { body } = await login().expect(200);
    const me = await http()
      .get('/auth/me')
      .set('Authorization', `Bearer ${body.accessToken}`)
      .expect(200);
    expect(me.body).toMatchObject({ email: emails.active, dealershipId });
  });
});

describe('refresh tokens (integration — needs PostgreSQL)', () => {
  it('rotates the refresh token on every use', async () => {
    const first = refreshCookieFrom(await login().expect(200));
    const refreshed = await http().post('/auth/refresh').set('Cookie', first).expect(200);
    expect(refreshed.body.accessToken).toEqual(expect.any(String));
    expect(refreshCookieFrom(refreshed)).not.toBe(first);
  });

  it('revokes the whole family when a rotated token is reused after its replacement was used', async () => {
    const original = refreshCookieFrom(await login().expect(200));
    const next = refreshCookieFrom(
      await http().post('/auth/refresh').set('Cookie', original).expect(200),
    );
    const latest = refreshCookieFrom(
      await http().post('/auth/refresh').set('Cookie', next).expect(200),
    );

    const reuse = await http().post('/auth/refresh').set('Cookie', original).expect(401);
    expect(reuse.body.code).toBe('AUTH_REFRESH_INVALID');
    expect(
      await prisma.auditLog.count({
        where: { action: 'auth.refresh.reuse_detected', actorUser: { email: emails.active } },
      }),
    ).toBeGreaterThan(0);
    // The legitimate newest token is revoked too, forcing a fresh login.
    await http().post('/auth/refresh').set('Cookie', latest).expect(401);
  });

  it('recovers from a lost refresh response, but only for a few seconds', async () => {
    const original = refreshCookieFrom(await login().expect(200));
    // The response to this refresh never reached the browser (e.g. the page reloaded).
    await http().post('/auth/refresh').set('Cookie', original).expect(200);
    const retried = await http().post('/auth/refresh').set('Cookie', original).expect(200);
    await http().post('/auth/refresh').set('Cookie', refreshCookieFrom(retried)).expect(200);

    const late = refreshCookieFrom(await login().expect(200));
    await http().post('/auth/refresh').set('Cookie', late).expect(200);
    await prisma.refreshToken.updateMany({
      where: { revokedAt: { not: null }, user: { email: emails.active } },
      data: { revokedAt: new Date(Date.now() - 60_000) },
    });
    await http().post('/auth/refresh').set('Cookie', late).expect(401);
  });

  it('fails without a cookie', async () => {
    const response = await http().post('/auth/refresh').expect(401);
    expect(response.body.code).toBe('AUTH_REFRESH_INVALID');
  });

  it('logout revokes the refresh token and clears the cookie', async () => {
    const cookie = refreshCookieFrom(await login().expect(200));
    const response = await http().post('/auth/logout').set('Cookie', cookie).expect(204);
    expect(([] as string[]).concat(response.headers['set-cookie'] ?? []).join(';')).toMatch(
      /refresh_token=;/,
    );
    await http().post('/auth/refresh').set('Cookie', cookie).expect(401);
  });

  it('stops refreshing once the account is deactivated', async () => {
    const cookie = refreshCookieFrom(await login().expect(200));
    await prisma.user.update({ where: { email: emails.active }, data: { isActive: false } });
    try {
      await http().post('/auth/refresh').set('Cookie', cookie).expect(401);
    } finally {
      await prisma.user.update({ where: { email: emails.active }, data: { isActive: true } });
    }
  });
});
