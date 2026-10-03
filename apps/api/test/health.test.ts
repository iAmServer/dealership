import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, describe, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

async function startApp(prismaOverride?: unknown): Promise<INestApplication> {
  let builder = Test.createTestingModule({ imports: [AppModule] });
  if (prismaOverride) builder = builder.overrideProvider(PrismaService).useValue(prismaOverride);
  const app = (await builder.compile()).createNestApplication();
  await app.init();
  return app;
}

describe('GET /health', () => {
  let app: INestApplication | undefined;

  afterEach(async () => {
    await app?.close();
  });

  it('reports ok when the database answers (integration — needs PostgreSQL)', async () => {
    app = await startApp();
    await request(app.getHttpServer()).get('/health').expect(200, { status: 'ok', database: 'ok' });
  });

  it('returns 503 when the database is unreachable', async () => {
    app = await startApp({
      $queryRaw: () => Promise.reject(new Error('connection refused')),
      $disconnect: () => Promise.resolve(),
    });
    await request(app.getHttpServer())
      .get('/health')
      .expect(503, { status: 'error', database: 'down' });
  });
});
