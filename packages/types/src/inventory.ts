/** Where a record came from (SPEC §8). */
export type DataSource = 'MOCK' | 'KEYLOOP';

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
