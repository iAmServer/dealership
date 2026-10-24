import 'reflect-metadata';
import { config } from 'dotenv';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configureApp } from './app.setup.js';

// Local development reads the repo-root .env; deployed environments set real variables.
config({ path: new URL('../../../.env', import.meta.url), quiet: true });

// PORT lets a second checkout run beside the first (e.g. e2e on other ports).
const PORT = Number(process.env.PORT) || 3001;

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  configureApp(app);
  await app.listen(PORT);
  console.log(`[api] listening on http://localhost:${PORT}`);
}

bootstrap().catch((error: unknown) => {
  console.error('[api] failed to start', error);
  process.exit(1);
});
