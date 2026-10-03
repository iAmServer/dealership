import type { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { afterEach, describe, it } from 'vitest';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { createTestApp } from './app.js';

describe('GET /health', () => {
  let app: INestApplication | undefined;

  afterEach(async () => {
    await app?.close();
  });

  it('is public and reports ok when the database answers (integration — needs PostgreSQL)', async () => {
    app = await createTestApp();
    await request(app.getHttpServer()).get('/health').expect(200, { status: 'ok', database: 'ok' });
  });

  it('returns 503 when the database is unreachable', async () => {
    app = await createTestApp((builder) =>
      builder.overrideProvider(PrismaService).useValue({
        $queryRaw: () => Promise.reject(new Error('connection refused')),
        $disconnect: () => Promise.resolve(),
      }),
    );
    await request(app.getHttpServer())
      .get('/health')
      .expect(503, { status: 'error', database: 'down' });
  });
});
