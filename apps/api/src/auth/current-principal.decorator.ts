import { createParamDecorator, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import type { AuthPrincipal } from '@dealership/types';
import type { Request } from 'express';
import { apiError } from '../common/api-error.js';

export const CurrentPrincipal = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthPrincipal => {
    const principal = context.switchToHttp().getRequest<Request>().principal;
    if (!principal) {
      throw new UnauthorizedException(apiError('AUTH_UNAUTHENTICATED', 'Authentication required'));
    }
    return principal;
  },
);
