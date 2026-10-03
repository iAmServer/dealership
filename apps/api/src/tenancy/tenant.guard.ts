import { CanActivate, ExecutionContext, Injectable, NotFoundException } from '@nestjs/common';
import type { Request } from 'express';
import { AuditService } from '../audit/audit.service.js';
import { apiError } from '../common/api-error.js';
import { PrismaService } from '../prisma/prisma.service.js';

export const ACT_AS_DEALERSHIP_HEADER = 'x-dealership-id';

/**
 * Resolves which dealership the request operates on (ADR-0003):
 * - Dealership users: always their own dealership. The header is ignored.
 * - SUPER_ADMIN: only the dealership named in `X-Dealership-Id`. Cross-tenant
 *   access is therefore always explicit and audited, never a default.
 */
@Injectable()
export class TenantGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const principal = request.principal;
    if (!principal) return true;

    if (principal.dealershipId) {
      request.tenant = { dealershipId: principal.dealershipId, actingAsSuperAdmin: false };
      return true;
    }

    const requested = request.header(ACT_AS_DEALERSHIP_HEADER);
    if (principal.role !== 'SUPER_ADMIN' || !requested) return true;

    const dealership = await this.prisma.dealership.findUnique({
      where: { id: requested },
      select: { id: true },
    });
    if (!dealership) throw new NotFoundException(apiError('NOT_FOUND', 'Dealership not found'));

    request.tenant = { dealershipId: dealership.id, actingAsSuperAdmin: true };
    await this.audit.record({
      action: 'tenant.super_admin_access',
      actorType: 'USER',
      actorUserId: principal.userId,
      dealershipId: dealership.id,
      changes: { route: `${request.method} ${request.path}` },
      ipAddress: request.ip,
    });
    return true;
  }
}
