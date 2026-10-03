import { Injectable } from '@nestjs/common';
import type { Prisma } from '@dealership/database';
import { toCustomer } from '@dealership/integrations';
import type { Customer, CustomerDetail, Page } from '@dealership/types';
import { notFound } from '../common/not-found.js';
import { contains, skipTake, toPage } from '../common/pagination.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { CustomerListParams } from './customers.schemas.js';

@Injectable()
export class CustomersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(dealershipId: string, query: CustomerListParams): Promise<Page<Customer>> {
    const search = query.search;
    const where: Prisma.CustomerWhereInput = {
      dealershipId,
      OR: search
        ? [
            { firstName: contains(search) },
            { lastName: contains(search) },
            { email: contains(search) },
            { phone: contains(search.replace(/\D/g, '') || search) },
          ]
        : undefined,
    };
    const [rows, total] = await Promise.all([
      this.prisma.customer.findMany({
        where,
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }, { id: 'asc' }],
        ...skipTake(query),
      }),
      this.prisma.customer.count({ where }),
    ]);
    return toPage(rows.map(toCustomer), total, query);
  }

  async get(dealershipId: string, id: string): Promise<CustomerDetail> {
    const row = await this.prisma.customer.findFirst({
      where: { id, dealershipId },
      include: { vehicles: { orderBy: { year: 'desc' } } },
    });
    if (!row) throw notFound('Customer');
    return {
      ...toCustomer(row),
      vehicles: row.vehicles.map((vehicle) => ({
        id: vehicle.id,
        vin: vehicle.vin,
        year: vehicle.year,
        make: vehicle.make,
        model: vehicle.model,
        trim: vehicle.trim ?? undefined,
        mileage: vehicle.mileage ?? undefined,
      })),
    };
  }
}
