import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { ApiEnv } from '@dealership/config/node';
import type { Request } from 'express';
import { timingSafeEqual } from 'node:crypto';
import { apiError } from '../common/api-error.js';
import { API_ENV } from '../config/api-env.js';

const sameSecret = (a: string, b: string) =>
  a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * The voice agent's internal routes: only a request carrying `VOICE_AGENT_SECRET`
 * gets through. Without the secret configured, the routes don't exist.
 */
@Injectable()
export class VoiceAgentGuard implements CanActivate {
  constructor(@Inject(API_ENV) private readonly env: ApiEnv) {}

  canActivate(context: ExecutionContext): boolean {
    const secret = this.env.VOICE_AGENT_SECRET;
    if (!secret) throw new NotFoundException(apiError('NOT_FOUND', 'Not found'));
    const header = context.switchToHttp().getRequest<Request>().headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : undefined;
    if (token && sameSecret(token, secret)) return true;
    throw new ForbiddenException(apiError('AUTH_FORBIDDEN', 'Invalid voice agent credentials'));
  }
}
