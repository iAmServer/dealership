import { ConflictException, Injectable } from '@nestjs/common';
import type { Prisma } from '@dealership/database';
import { toCustomer } from '@dealership/integrations';
import type { Customer, CustomerDetail, Page } from '@dealership/types';
import { apiError } from '../common/api-error.js';
import { notFound } from '../common/not-found.js';
import { DealershipProviderFactory } from '../integrations/dealership-provider.factory.js';
import { contains, skipTake, toPage } from '../common/pagination.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CreateCustomerInput,
  CustomerListParams,
  CustomerLookupInput,
  UpdateCustomerInput,
} from './customers.schemas.js';

@Injectable()
export class CustomersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly providers: DealershipProviderFactory,
  ) {}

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

  /** Exact match on email or phone, through the dealership's provider. */
  async lookup(dealershipId: string, query: CustomerLookupInput): Promise<Customer> {
    const provider = await this.providers.forDealership(dealershipId);
    const customer = await provider.findCustomer(query);
    if (!customer) throw notFound('Customer');
    return customer;
  }

  async create(dealershipId: string, input: CreateCustomerInput): Promise<Customer> {
    await this.assertNoDuplicate(dealershipId, input);
    const row = await this.prisma.customer.create({ data: { ...input, dealershipId } });
    return toCustomer(row);
  }

  async update(dealershipId: string, id: string, input: UpdateCustomerInput): Promise<Customer> {
    await this.assertNoDuplicate(dealershipId, input, id);
    const { count } = await this.prisma.customer.updateMany({
      where: { id, dealershipId },
      data: input,
    });
    if (count === 0) throw notFound('Customer');
    return this.get(dealershipId, id);
  }

  /**
   * One customer per email and per phone number within a dealership, so leads and
   * conversations attach to the same person. The response names the existing record.
   */
  private async assertNoDuplicate(
    dealershipId: string,
    contact: { email?: string | null; phone?: string | null },
    exceptId?: string,
  ): Promise<void> {
    const matches = [
      contact.email ? { email: contact.email } : undefined,
      contact.phone ? { phone: contact.phone } : undefined,
    ].filter((match) => match !== undefined);
    if (!matches.length) return;
    const existing = await this.prisma.customer.findFirst({
      where: { dealershipId, OR: matches, NOT: exceptId ? { id: exceptId } : undefined },
      select: { id: true },
    });
    if (existing) {
      throw new ConflictException(
        apiError('CONFLICT', 'A customer with this email or phone already exists', {
          existingCustomerId: existing.id,
        }),
      );
    }
  }
}
