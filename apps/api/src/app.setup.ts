import type { NestExpressApplication } from '@nestjs/platform-express';
import { WsAdapter } from '@nestjs/platform-ws';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';

/** Public web-chat routes the widget calls from dealership websites. */
const PUBLIC_CHAT_PATHS = new Set(['/chat/sessions', '/chat/messages', '/chat/widget-config']);

/**
 * CORS for the widget only: any site may call these anonymous routes (the widget
 * key and its allowed origins decide), without cookies. Every other route stays
 * same-origin (the dashboard goes through the web app's /api proxy).
 */
function chatCors(req: Request, res: Response, next: NextFunction): void {
  const origin = req.header('origin');
  if (!origin || !PUBLIC_CHAT_PATHS.has(req.path)) return next();
  res.setHeader('Access-Control-Allow-Origin', origin);
  res.setHeader('Vary', 'Origin');
  if (req.method !== 'OPTIONS') return next();
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
  res.setHeader('Access-Control-Allow-Headers', 'content-type, x-chat-session');
  res.setHeader('Access-Control-Max-Age', '600');
  res.status(204).end();
}

/** Shared by main.ts and tests so both run the same middleware. */
export function configureApp(app: NestExpressApplication): void {
  app.use(cookieParser());
  app.use(chatCors);
  app.useWebSocketAdapter(new WsAdapter(app));
  // The web app proxies /api/* to the API from localhost; trust its X-Forwarded-For
  // so rate limiting sees the real client address.
  app.set('trust proxy', 'loopback');
  app.enableShutdownHooks();
}
