import { Injectable } from '@nestjs/common';
import type { Prisma } from '@dealership/database';
import { toVehicle } from '@dealership/integrations';
import type { Page, Vehicle } from '@dealership/types';
import { notFound } from '../common/not-found.js';
import { contains, skipTake, toPage } from '../common/pagination.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { VehicleListParams } from './vehicles.schemas.js';

/** Reads the local synchronized inventory table (SPEC §8, §29). */
@Injectable()
export class VehiclesService {
  constructor(private readonly prisma: PrismaService) {}

  async list(dealershipId: string, query: VehicleListParams): Promise<Page<Vehicle>> {
    const where: Prisma.VehicleWhereInput = {
      dealershipId,
      condition: query.condition,
      status: query.status,
      OR: query.search
        ? [
            { vin: contains(query.search) },
            { stockNumber: contains(query.search) },
            { make: contains(query.search) },
            { model: contains(query.search) },
          ]
        : undefined,
    };
    const [rows, total] = await Promise.all([
      this.prisma.vehicle.findMany({
        where,
        orderBy: [{ year: 'desc' }, { make: 'asc' }, { model: 'asc' }, { id: 'asc' }],
        ...skipTake(query),
      }),
      this.prisma.vehicle.count({ where }),
    ]);
    return toPage(rows.map(toVehicle), total, query);
  }

  async get(dealershipId: string, id: string): Promise<Vehicle> {
    const row = await this.prisma.vehicle.findFirst({ where: { id, dealershipId } });
    if (!row) throw notFound('Vehicle');
    return toVehicle(row);
  }
}
