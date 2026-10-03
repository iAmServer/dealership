import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';

/** Shared by main.ts and tests so both run the same middleware. */
export function configureApp(app: NestExpressApplication): void {
  app.use(cookieParser());
  // The web app proxies /api/* to the API from localhost; trust its X-Forwarded-For
  // so rate limiting sees the real client address.
  app.set('trust proxy', 'loopback');
  app.enableShutdownHooks();
}
