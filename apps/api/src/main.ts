import 'reflect-metadata';
import { config } from 'dotenv';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';

// Local development reads the repo-root .env; deployed environments set real variables.
config({ path: new URL('../../../.env', import.meta.url), quiet: true });

const PORT = 3001;

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  await app.listen(PORT);
  console.log(`[api] listening on http://localhost:${PORT}`);
}

bootstrap().catch((error: unknown) => {
  console.error('[api] failed to start', error);
  process.exit(1);
});
