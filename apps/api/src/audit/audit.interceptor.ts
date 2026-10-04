import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Prisma } from '@dealership/database';
import type { Request } from 'express';
import { from, mergeMap, type Observable } from 'rxjs';
import { AUDIT_ACTION, type AuditMetadata } from './audited.decorator.js';
import { AuditService } from './audit.service.js';
import { redactSecrets } from '@dealership/config';

/** Writes one audit event after each successful @Audited request. */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly audit: AuditService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const metadata = this.reflector.get<AuditMetadata | null | undefined>(
      AUDIT_ACTION,
      context.getHandler(),
    );
    const request = context.switchToHttp().getRequest<Request>();
    if (!metadata || !request.principal) return next.handle();

    return next
      .handle()
      .pipe(
        mergeMap((response) => from(this.record(metadata, request, response).then(() => response))),
      );
  }

  private record(metadata: AuditMetadata, request: Request, response: unknown): Promise<void> {
    const responseId = (response as { id?: unknown } | null)?.id;
    const paramId = request.params?.id;
    return this.audit.record({
      action: metadata.action,
      actorType: 'USER',
      actorUserId: request.principal!.userId,
      dealershipId: request.tenant?.dealershipId ?? request.principal!.dealershipId,
      entityType: metadata.entityType,
      // `:id`, else the created record's id, else another route param (e.g. `:provider`).
      entityId:
        typeof paramId === 'string'
          ? paramId
          : typeof responseId === 'string'
            ? responseId
            : Object.values(request.params ?? {}).find((value) => typeof value === 'string'),
      changes: redactSecrets(request.body ?? {}) as Prisma.InputJsonValue,
      ipAddress: request.ip,
    });
  }
}
