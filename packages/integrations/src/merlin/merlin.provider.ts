import type { InventoryFilters, Vehicle, VehicleCondition, VehicleStatus } from '@dealership/types';
import type { PrismaClient } from '@dealership/database';
import type { InventoryProvider } from '../dealership-provider.js';
import { DealershipProviderError } from '../dealership-provider.js';
import type { MerlinClient, MerlinQuery, MerlinVehicle } from './merlin.client.js';

const CONDITION: Record<MerlinVehicle['etat'], VehicleCondition> = {
  NEUF: 'NEW',
  USAGE: 'USED',
  CERTIFIE: 'CERTIFIED',
};
const ETAT = Object.fromEntries(Object.entries(CONDITION).map(([k, v]) => [v, k])) as Record<
  VehicleCondition,
  MerlinVehicle['etat']
>;
const STATUS: Record<MerlinVehicle['statut'], VehicleStatus> = {
  DISPONIBLE: 'AVAILABLE',
  EN_TRANSIT: 'IN_TRANSIT',
  RESERVE: 'RESERVED',
  VENDU: 'SOLD',
  NON_DISPONIBLE: 'UNAVAILABLE',
};
const STATUT = Object.fromEntries(Object.entries(STATUS).map(([k, v]) => [v, k])) as Record<
  VehicleStatus,
  MerlinVehicle['statut']
>;

/** Merlin not answering is an outage (UNAVAILABLE): the assistant hands off instead of guessing. */
async function reach<T>(call: () => Promise<T>): Promise<T> {
  try {
    return await call();
  } catch (error) {
    if (error instanceof DealershipProviderError) throw error;
    throw new DealershipProviderError(
      'UNAVAILABLE',
      `Merlin is unavailable: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 100;

/**
 * The dealership's live inventory in Merlin (no local copy). Vehicle ids are
 * `mrl_<dealershipId>_<stock number>`: stable, and the id of the reference row a
 * lead or appointment creates, so local links and Merlin lookups agree.
 */
export class MerlinInventoryProvider implements InventoryProvider {
  private readonly prefix: string;

  constructor(
    readonly dealershipId: string,
    private readonly client: MerlinClient,
    private readonly db: Pick<PrismaClient, 'vehicle'>,
  ) {
    this.prefix = `mrl_${dealershipId}_`;
  }

  async searchInventory(filters: InventoryFilters): Promise<Vehicle[]> {
    const limit = Math.min(filters.limit ?? DEFAULT_LIMIT, MAX_LIMIT);
    const query: MerlinQuery = {
      marque: filters.make,
      modele: filters.model,
      version: filters.trim,
      carrosserie: filters.bodyStyle,
      anneeMin: filters.yearMin,
      anneeMax: filters.yearMax,
      prixMin: filters.priceMin,
      prixMax: filters.priceMax,
      kmMax: filters.mileageMax,
      etats: filters.condition?.map((condition) => ETAT[condition]),
      statuts: filters.status?.map((status) => STATUT[status]),
    };
    const wanted = (filters.features ?? []).map((feature) => feature.toLowerCase());
    return (await reach(() => this.client.search(query)))
      .filter((v) =>
        wanted.every((feature) => v.equipements.some((has) => has.toLowerCase() === feature)),
      )
      .slice(0, limit)
      .map((v) => this.toVehicle(v));
  }

  async getVehicle(vehicleId: string): Promise<Vehicle | null> {
    if (!vehicleId.startsWith(this.prefix)) return null;
    const found = await reach(() => this.client.get(vehicleId.slice(this.prefix.length)));
    return found && this.toVehicle(found);
  }

  async testConnection(): Promise<void> {
    await reach(() => this.client.ping());
  }

  /** Keeps a current copy of one referenced vehicle, so leads and appointments can point at it. */
  async ensureReference(vehicleId: string): Promise<void> {
    const vehicle = await this.getVehicle(vehicleId);
    if (!vehicle) throw new DealershipProviderError('NOT_FOUND', 'Vehicle not found in Merlin');
    const { id: _id, dealershipId: _dealership, source: _source, ...fields } = vehicle;
    const data = {
      ...fields,
      stockNumber: fields.stockNumber ?? null,
      trim: fields.trim ?? null,
      bodyStyle: fields.bodyStyle ?? null,
      exteriorColor: fields.exteriorColor ?? null,
      interiorColor: fields.interiorColor ?? null,
      mileage: fields.mileage ?? null,
      price: fields.price ?? null,
      msrp: fields.msrp ?? null,
      images: fields.images ?? [],
      source: 'MERLIN' as const,
      externalId: fields.stockNumber ?? null,
    };
    await this.db.vehicle.upsert({
      where: { id: vehicleId },
      create: { id: vehicleId, dealershipId: this.dealershipId, ...data },
      update: data,
    });
  }

  private toVehicle(v: MerlinVehicle): Vehicle {
    return {
      id: `${this.prefix}${v.noStock}`,
      dealershipId: this.dealershipId,
      vin: v.niv,
      stockNumber: v.noStock,
      year: v.annee,
      make: v.marque,
      model: v.modele,
      trim: v.version ?? undefined,
      bodyStyle: v.carrosserie ?? undefined,
      exteriorColor: v.couleurExterieure ?? undefined,
      interiorColor: v.couleurInterieure ?? undefined,
      mileage: v.kilometrage ?? undefined,
      condition: CONDITION[v.etat],
      price: v.prixVente ?? undefined,
      msrp: v.pdsf ?? undefined,
      status: STATUS[v.statut],
      features: v.equipements,
      images: v.photos,
      source: 'MERLIN',
    };
  }
}
