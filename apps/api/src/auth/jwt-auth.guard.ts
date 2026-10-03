import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { Request } from 'express';
import { apiError } from '../common/api-error.js';
import { IS_PUBLIC } from './public.decorator.js';
import { principalFromClaims, type AccessTokenClaims } from './tokens.js';

/**
 * Global guard: every route requires a valid access token unless marked @Public().
 * Access tokens are short-lived, so the user record is not re-read per request.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<Request>();
    const token = /^Bearer (.+)$/.exec(request.headers.authorization ?? '')?.[1];
    if (!token) throw this.unauthenticated();
    try {
      request.principal = principalFromClaims(await this.jwt.verifyAsync<AccessTokenClaims>(token));
    } catch {
      throw this.unauthenticated();
    }
    return true;
  }

  private unauthenticated(): UnauthorizedException {
    return new UnauthorizedException(apiError('AUTH_UNAUTHENTICATED', 'Authentication required'));
  }
}
