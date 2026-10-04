import { Injectable } from '@nestjs/common';
import type { Prisma } from '@dealership/database';
import { toLead } from '@dealership/integrations';
import type { LeadListItem, Page } from '@dealership/types';
import { notFound } from '../common/not-found.js';
import { skipTake, toPage } from '../common/pagination.js';
import { PERSON_REF, toPersonRef, toVehicleRef, VEHICLE_REF } from '../common/refs.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { LeadListParams } from './leads.schemas.js';

const INCLUDE = { customer: PERSON_REF, vehicle: VEHICLE_REF, assignedUser: PERSON_REF } as const;
type LeadRow = Prisma.LeadGetPayload<{ include: typeof INCLUDE }>;

function toListItem(row: LeadRow): LeadListItem {
  return {
    ...toLead(row),
    customer: toPersonRef(row.customer),
    vehicle: row.vehicle ? toVehicleRef(row.vehicle) : undefined,
    assignedUser: row.assignedUser ? toPersonRef(row.assignedUser) : undefined,
  };
}

@Injectable()
export class LeadsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(dealershipId: string, query: LeadListParams): Promise<Page<LeadListItem>> {
    const where: Prisma.LeadWhereInput = {
      dealershipId,
      status: query.status,
      source: query.source,
      assignedUserId: query.assignedUserId,
      customerId: query.customerId,
    };
    const [rows, total] = await Promise.all([
      this.prisma.lead.findMany({
        where,
        include: INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...skipTake(query),
      }),
      this.prisma.lead.count({ where }),
    ]);
    return toPage(rows.map(toListItem), total, query);
  }

  async get(dealershipId: string, id: string): Promise<LeadListItem> {
    const row = await this.prisma.lead.findFirst({ where: { id, dealershipId }, include: INCLUDE });
    if (!row) throw notFound('Lead');
    return toListItem(row);
  }
}
