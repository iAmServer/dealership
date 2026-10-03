import { BadRequestException, createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';
import { apiError } from '../common/api-error.js';
import type { TenantContext } from './tenant-context.js';

/**
 * The dealership this request operates on. Every service method that touches
 * dealership-owned data takes `tenant.dealershipId` as its first argument.
 */
export const CurrentTenant = createParamDecorator(
  (_data: unknown, context: ExecutionContext): TenantContext => {
    const tenant = context.switchToHttp().getRequest<Request>().tenant;
    if (!tenant) {
      throw new BadRequestException(
        apiError('TENANT_REQUIRED', 'Choose a dealership with the X-Dealership-Id header'),
      );
    }
    return tenant;
  },
);
