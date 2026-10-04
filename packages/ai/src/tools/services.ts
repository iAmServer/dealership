import type {
  Department,
  DepartmentOpeningHours,
  RetrievedDocument,
  InventoryFilters,
  ToolContext,
  Vehicle,
  VehicleComparison,
  VectorSearchOptions,
} from '@dealership/types';

/** What the assistant may say about the dealership itself. */
export interface DealershipProfile {
  name: string;
  phone?: string;
  email?: string;
  website?: string;
  address?: string;
  timeZone: string;
  hours: Record<Department, DepartmentOpeningHours[]>;
}

/**
 * The port AI tools call (ADR-0005). `apps/api` implements it with Nest
 * services, so `packages/ai` never imports Nest, Prisma or a provider. Every
 * method takes the runtime's `ToolContext` and scopes to its dealership.
 * Later stages add leads, appointments and service.
 */
export interface ToolServices {
  dealership: {
    getProfile(context: ToolContext): Promise<DealershipProfile>;
  };
  knowledge: {
    search(
      context: ToolContext,
      query: string,
      options?: Pick<VectorSearchOptions, 'topK' | 'documentTypes'>,
    ): Promise<RetrievedDocument[]>;
  };
  /** Live inventory through the dealership's provider (SPEC §8). */
  inventory: {
    search(context: ToolContext, filters: InventoryFilters): Promise<Vehicle[]>;
    /** `null` when the vehicle doesn't exist in this dealership. */
    get(context: ToolContext, vehicleId: string): Promise<Vehicle | null>;
    /** `null` when any of the vehicles doesn't exist in this dealership. */
    compare(context: ToolContext, vehicleIds: string[]): Promise<VehicleComparison | null>;
  };
}
