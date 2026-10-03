import { Injectable } from '@nestjs/common';
import type { InventoryFilters, Vehicle, VehicleComparison } from '@dealership/types';
import { notFound } from '../common/not-found.js';
import { DealershipProviderFactory } from '../integrations/dealership-provider.factory.js';
import { compareVehicles } from './comparison.js';

/**
 * Live inventory through the dealership's provider (SPEC §8): availability always
 * comes from dealership data, never from search over documents. The Sales Agent's
 * inventory tools (Phase 5) call this service.
 */
@Injectable()
export class InventoryService {
  constructor(private readonly providers: DealershipProviderFactory) {}

  async search(dealershipId: string, filters: InventoryFilters): Promise<Vehicle[]> {
    const provider = await this.providers.forDealership(dealershipId);
    return provider.searchInventory(filters);
  }

  async compare(dealershipId: string, vehicleIds: string[]): Promise<VehicleComparison> {
    const provider = await this.providers.forDealership(dealershipId);
    const vehicles = await Promise.all(vehicleIds.map((id) => provider.getVehicle(id)));
    if (vehicles.some((vehicle) => vehicle === null)) throw notFound('Vehicle');
    return compareVehicles(vehicles as Vehicle[]);
  }
}
