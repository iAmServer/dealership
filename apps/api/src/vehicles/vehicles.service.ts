import { ConflictException, Injectable } from '@nestjs/common';
import type { Prisma } from '@dealership/database';
import { toVehicle } from '@dealership/integrations';
import type { Page, Vehicle, VehicleFloorPrice } from '@dealership/types';
import { apiError } from '../common/api-error.js';
import { notFound } from '../common/not-found.js';
import { contains, skipTake, toPage } from '../common/pagination.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CreateVehicleInput,
  FloorPriceInput,
  UpdateVehicleInput,
  VehicleListParams,
} from './vehicles.schemas.js';

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'P2002';
}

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

  async create(dealershipId: string, input: CreateVehicleInput): Promise<Vehicle> {
    await this.assertLocallyManaged(dealershipId);
    const row = await this.withUniqueCheck(() =>
      this.prisma.vehicle.create({ data: { ...input, dealershipId, source: 'MOCK' } }),
    );
    return toVehicle(row);
  }

  async update(dealershipId: string, id: string, input: UpdateVehicleInput): Promise<Vehicle> {
    await this.assertLocallyManaged(dealershipId);
    const { count } = await this.withUniqueCheck(() =>
      this.prisma.vehicle.updateMany({ where: { id, dealershipId }, data: input }),
    );
    if (count === 0) throw notFound('Vehicle');
    return this.get(dealershipId, id);
  }

  async floorPrice(dealershipId: string, id: string): Promise<VehicleFloorPrice> {
    const row = await this.prisma.vehicle.findFirst({
      where: { id, dealershipId },
      select: { floorPrice: true },
    });
    if (!row) throw notFound('Vehicle');
    return { floorPrice: row.floorPrice == null ? null : Number(row.floorPrice) };
  }

  /**
   * Allowed for DMS-backed dealerships too: the floor is the dealership's own, and the
   * inventory sync never writes it.
   */
  async setFloorPrice(
    dealershipId: string,
    id: string,
    input: FloorPriceInput,
  ): Promise<VehicleFloorPrice> {
    const { count } = await this.prisma.vehicle.updateMany({
      where: { id, dealershipId },
      data: { floorPrice: input.floorPrice },
    });
    if (count === 0) throw notFound('Vehicle');
    return { floorPrice: input.floorPrice };
  }

  /** A DMS-backed dealership's next inventory sync would overwrite local edits. */
  private async assertLocallyManaged(dealershipId: string): Promise<void> {
    const dealership = await this.prisma.dealership.findUnique({
      where: { id: dealershipId },
      select: { provider: true },
    });
    if (dealership?.provider !== 'MOCK') {
      throw new ConflictException(
        apiError('INVENTORY_MANAGED_EXTERNALLY', 'Inventory is managed in the dealership DMS'),
      );
    }
  }

  private async withUniqueCheck<T>(write: () => Promise<T>): Promise<T> {
    try {
      return await write();
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          apiError('CONFLICT', 'A vehicle with this VIN or stock number already exists'),
        );
      }
      throw error;
    }
  }
}
