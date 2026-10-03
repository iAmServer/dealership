import type { PersonRef, VehicleRef } from '@dealership/types';

/** Prisma selections for the people and vehicles a list item refers to. */
export const PERSON_REF = { select: { id: true, firstName: true, lastName: true } } as const;
export const VEHICLE_REF = {
  select: { id: true, year: true, make: true, model: true, trim: true },
} as const;

type VehicleRow = { id: string; year: number; make: string; model: string; trim: string | null };

export function toVehicleRef(row: VehicleRow): VehicleRef {
  return {
    id: row.id,
    year: row.year,
    make: row.make,
    model: row.model,
    trim: row.trim ?? undefined,
  };
}

export function toPersonRef(row: PersonRef): PersonRef {
  return { id: row.id, firstName: row.firstName, lastName: row.lastName };
}
