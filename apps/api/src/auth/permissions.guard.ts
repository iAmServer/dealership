import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { hasPermission } from '@dealership/config';
import type { Permission } from '@dealership/types';
import type { Request } from 'express';
import { AuditService } from '../audit/audit.service.js';
import { apiError } from '../common/api-error.js';
import { REQUIRED_PERMISSIONS } from './permissions.decorator.js';

/** Runs after JwtAuthGuard. Public routes have no principal and declare no permissions. */
@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly audit: AuditService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<Permission[] | undefined>(
      REQUIRED_PERMISSIONS,
      [context.getHandler(), context.getClass()],
    );
    const request = context.switchToHttp().getRequest<Request>();
    const principal = request.principal;
    if (!required?.length || !principal) return true;

    const missing = required.filter((permission) => !hasPermission(principal.role, permission));
    if (!missing.length) return true;

    await this.audit.record({
      action: 'permission.denied',
      actorType: 'USER',
      actorUserId: principal.userId,
      dealershipId: principal.dealershipId,
      changes: { route: `${request.method} ${request.route?.path ?? request.path}`, missing },
      ipAddress: request.ip,
    });
    throw new ForbiddenException(
      apiError('AUTH_FORBIDDEN', 'You do not have permission to do this'),
    );
  }
}
