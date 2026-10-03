import { createPrismaClient } from '@dealership/database';
import type { INestApplication } from '@nestjs/common';
import { hash } from '@node-rs/argon2';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './app.js';

const prisma = createPrismaClient(process.env.DATABASE_URL!);
const runId = randomUUID().slice(0, 8);
const PASSWORD = 'correct horse battery staple';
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
  await prisma.dealership.create({
    data: { id: dealershipId, name: 'Auth test', slug: dealershipId, isDemo: true },
  });
  const passwordHash = await hash(PASSWORD);
  const base = {
    dealershipId,
    passwordHash,
    firstName: 'Test',
    lastName: 'User',
    role: 'SALES_AGENT' as const,
  };
  await prisma.user.createMany({
    data: [
      { ...base, email: emails.active, locale: 'fr-CA' },
      { ...base, email: emails.inactive, isActive: false },
      { ...base, email: emails.throttled },
    ],
  });
  app = await createTestApp();
});

afterAll(async () => {
  await app?.close();
  await prisma.user.deleteMany({ where: { dealershipId } });
  await prisma.dealership.delete({ where: { id: dealershipId } });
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

  it('revokes the whole family when a rotated token is reused', async () => {
    const original = refreshCookieFrom(await login().expect(200));
    const next = refreshCookieFrom(
      await http().post('/auth/refresh').set('Cookie', original).expect(200),
    );

    const reuse = await http().post('/auth/refresh').set('Cookie', original).expect(401);
    expect(reuse.body.code).toBe('AUTH_REFRESH_INVALID');
    // The legitimate newer token is revoked too, forcing a fresh login.
    await http().post('/auth/refresh').set('Cookie', next).expect(401);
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
