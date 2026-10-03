import { Injectable } from '@nestjs/common';
import type { ServiceRecord } from '@dealership/types';
import { notFound } from '../common/not-found.js';
import { DealershipProviderFactory } from '../integrations/dealership-provider.factory.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ServiceHistoryQuery } from './service-requests.schemas.js';

/** Completed service work, from the dealership's provider (the DMS of record). */
@Injectable()
export class ServiceHistoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly providers: DealershipProviderFactory,
  ) {}

  async history(dealershipId: string, query: ServiceHistoryQuery): Promise<ServiceRecord[]> {
    const vehicleIds = query.customerVehicleId
      ? [await this.assertVehicle(dealershipId, query.customerVehicleId)]
      : await this.customerVehicleIds(dealershipId, query.customerId!);
    const provider = await this.providers.forDealership(dealershipId);
    const records = (
      await Promise.all(vehicleIds.map((id) => provider.getServiceHistory(id)))
    ).flat();
    return records.sort((a, b) => b.serviceDate.localeCompare(a.serviceDate));
  }

  private async assertVehicle(dealershipId: string, id: string): Promise<string> {
    const vehicle = await this.prisma.customerVehicle.findFirst({
      where: { id, dealershipId },
      select: { id: true },
    });
    if (!vehicle) throw notFound('Vehicle');
    return vehicle.id;
  }

  private async customerVehicleIds(dealershipId: string, customerId: string): Promise<string[]> {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, dealershipId },
      select: { vehicles: { select: { id: true } } },
    });
    if (!customer) throw notFound('Customer');
    return customer.vehicles.map((vehicle) => vehicle.id);
  }
}
