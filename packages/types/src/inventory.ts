import type { IntegrationProviderId } from './integration.js';
/** Systems no longer integrated: records that came from them keep saying so. */
export type LegacyDataSource =
  | 'KEYLOOP'
  | 'VINSOLUTIONS'
  | 'ELEAD'
  | 'DEALERSOCKET'
  | 'CDK'
  | 'REYNOLDS'
  | 'PBS'
  | 'DEALERTRACK'
  | 'SALESFORCE';

/** Where a record comes from: the mock or a connected system (Stage 11.1, SPEC §8). */
export type DataSource = IntegrationProviderId | LegacyDataSource;

export type VehicleCondition = 'NEW' | 'USED' | 'CERTIFIED';

export type VehicleStatus = 'AVAILABLE' | 'RESERVED' | 'SOLD' | 'IN_TRANSIT' | 'UNAVAILABLE';

/** A dealership inventory vehicle (SPEC §8). Prices are CAD. */
export interface Vehicle {
  id: string;
  dealershipId: string;
  vin: string;
  stockNumber?: string;
  year: number;
  make: string;
  model: string;
  trim?: string;
  bodyStyle?: string;
  exteriorColor?: string;
  interiorColor?: string;
  mileage?: number;
  condition: VehicleCondition;
  price?: number;
  msrp?: number;
  status: VehicleStatus;
  features: string[];
  images?: string[];
  source: DataSource;
}

/**
 * The unit's floor price (Stage 12.2): staff with `inventory:manage` only. The assistant
 * refuses offers below it and never learns it. `null` when none is set.
 */
export interface VehicleFloorPrice {
  floorPrice: number | null;
}

/** All filters are optional and combined with AND. Text filters are case-insensitive. */
export interface InventoryFilters {
  make?: string;
  model?: string;
  trim?: string;
  bodyStyle?: string;
  yearMin?: number;
  yearMax?: number;
  priceMin?: number;
  priceMax?: number;
  mileageMax?: number;
  condition?: VehicleCondition[];
  status?: VehicleStatus[];
  /** Vehicles must have every listed feature. */
  features?: string[];
  /** Default 20, maximum 100. */
  limit?: number;
}

/** Side-by-side comparison of 2–4 vehicles, in the order requested. */
export interface VehicleComparison {
  vehicles: Vehicle[];
  /** One row per attribute; `differs` is true when the vehicles don't all share the value. */
  attributes: { field: ComparedField; values: (string | number | null)[]; differs: boolean }[];
  /** Every feature any of the vehicles has, with which vehicles have it. */
  features: { feature: string; present: boolean[] }[];
}

export type ComparedField =
  | 'year'
  | 'make'
  | 'model'
  | 'trim'
  | 'bodyStyle'
  | 'condition'
  | 'status'
  | 'price'
  | 'msrp'
  | 'mileage'
  | 'exteriorColor'
  | 'interiorColor';

/** Admin-maintained inventory. Only for dealerships whose provider is MOCK (local data). */
export interface CreateVehicleRequest {
  vin: string;
  stockNumber?: string;
  year: number;
  make: string;
  model: string;
  trim?: string;
  bodyStyle?: string;
  exteriorColor?: string;
  interiorColor?: string;
  mileage?: number;
  condition: VehicleCondition;
  price?: number;
  msrp?: number;
  status?: VehicleStatus;
  features?: string[];
}

/** `null` clears an optional field; omitted fields are unchanged. The VIN cannot be changed. */
export type UpdateVehicleRequest = {
  [K in Exclude<keyof CreateVehicleRequest, 'vin'>]?: CreateVehicleRequest[K] | null;
};
