import { Injectable } from '@nestjs/common';
import type { LeadActivityType } from '@dealership/database';
import type { LeadActivity } from '@dealership/types';
import { PERSON_REF, toPersonRef } from '../common/refs.js';
import { PrismaService } from '../prisma/prisma.service.js';

export interface ActivityInput {
  type: LeadActivityType;
  fromValue?: string | null;
  toValue?: string | null;
  note?: string;
}

/** Append-only lead history (who changed what, when). */
@Injectable()
export class LeadActivitiesService {
  constructor(private readonly prisma: PrismaService) {}

  /** `actorUserId` null means the AI assistant made the change. */
  async record(
    dealershipId: string,
    leadId: string,
    actorUserId: string | null,
    entries: ActivityInput[],
  ): Promise<void> {
    if (!entries.length) return;
    await this.prisma.leadActivity.createMany({
      data: entries.map((entry) => ({
        ...entry,
        dealershipId,
        leadId,
        actorType: actorUserId ? ('USER' as const) : ('AI' as const),
        actorUserId,
      })),
    });
  }

  async list(dealershipId: string, leadId: string): Promise<LeadActivity[]> {
    const rows = await this.prisma.leadActivity.findMany({
      where: { dealershipId, leadId },
      include: { actorUser: PERSON_REF },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map((row) => ({
      id: row.id,
      leadId: row.leadId,
      type: row.type,
      actorType: row.actorType,
      actor: row.actorUser ? toPersonRef(row.actorUser) : undefined,
      fromValue: row.fromValue ?? undefined,
      toValue: row.toValue ?? undefined,
      note: row.note ?? undefined,
      createdAt: row.createdAt.toISOString(),
    }));
  }
}
