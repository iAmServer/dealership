import { Injectable } from '@nestjs/common';
import type { Prisma } from '@dealership/database';
import { toAppointment } from '@dealership/integrations';
import type { AppointmentListItem, Page } from '@dealership/types';
import { notFound } from '../common/not-found.js';
import { skipTake, toPage } from '../common/pagination.js';
import { PERSON_REF, toPersonRef, toVehicleRef, VEHICLE_REF } from '../common/refs.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AppointmentListParams } from './appointments.schemas.js';

const INCLUDE = {
  customer: PERSON_REF,
  vehicle: VEHICLE_REF,
  customerVehicle: VEHICLE_REF,
  assignedUser: PERSON_REF,
} as const;
type AppointmentRow = Prisma.AppointmentGetPayload<{ include: typeof INCLUDE }>;

function toListItem(row: AppointmentRow): AppointmentListItem {
  const vehicle = row.vehicle ?? row.customerVehicle;
  return {
    ...toAppointment(row),
    customer: toPersonRef(row.customer),
    vehicle: vehicle ? toVehicleRef(vehicle) : undefined,
    assignedUser: row.assignedUser ? toPersonRef(row.assignedUser) : undefined,
  };
}

@Injectable()
export class AppointmentsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    dealershipId: string,
    query: AppointmentListParams,
  ): Promise<Page<AppointmentListItem>> {
    const where: Prisma.AppointmentWhereInput = {
      dealershipId,
      type: query.type,
      status: query.status,
      customerId: query.customerId,
      startsAt: {
        gte: query.from ? new Date(query.from) : undefined,
        lt: query.to ? new Date(query.to) : undefined,
      },
    };
    const [rows, total] = await Promise.all([
      this.prisma.appointment.findMany({
        where,
        include: INCLUDE,
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        ...skipTake(query),
      }),
      this.prisma.appointment.count({ where }),
    ]);
    return toPage(rows.map(toListItem), total, query);
  }

  async get(dealershipId: string, id: string): Promise<AppointmentListItem> {
    const row = await this.prisma.appointment.findFirst({
      where: { id, dealershipId },
      include: INCLUDE,
    });
    if (!row) throw notFound('Appointment');
    return toListItem(row);
  }
}
