import { Injectable, Logger } from '@nestjs/common';
import type { ActorType, Prisma } from '@dealership/database';
import { PrismaService } from '../prisma/prisma.service.js';

export interface AuditEvent {
  action: string;
  actorType: ActorType;
  dealershipId?: string | null;
  actorUserId?: string | null;
  entityType?: string;
  entityId?: string;
  /** Must never contain passwords, tokens or other secrets. */
  changes?: Prisma.InputJsonValue;
  ipAddress?: string;
}

/** Append-only audit trail. A failed write is logged, never surfaced to the caller. */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async record(event: AuditEvent): Promise<void> {
    try {
      await this.prisma.auditLog.create({ data: event });
    } catch (error) {
      this.logger.error(`Failed to write audit event ${event.action}`, error as Error);
    }
  }
}
