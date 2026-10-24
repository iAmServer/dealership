import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';

export const vehicleListSchema = pageQuerySchema.extend({
  search: z.string().trim().min(1).max(100).optional(),
  condition: z.enum(['NEW', 'USED', 'CERTIFIED']).optional(),
  status: z.enum(['AVAILABLE', 'RESERVED', 'SOLD', 'IN_TRANSIT', 'UNAVAILABLE']).optional(),
});

export type VehicleListParams = z.infer<typeof vehicleListSchema>;

const optionalText = (max: number) => z.string().trim().min(1).max(max);
const price = z.number().nonnegative().max(10_000_000).multipleOf(0.01);

const vehicleFields = {
  stockNumber: optionalText(40),
  year: z
    .number()
    .int()
    .min(1950)
    .max(new Date().getFullYear() + 2),
  make: optionalText(60),
  model: optionalText(60),
  trim: optionalText(60),
  bodyStyle: optionalText(40),
  exteriorColor: optionalText(60),
  interiorColor: optionalText(60),
  mileage: z.number().int().nonnegative().max(2_000_000),
  condition: z.enum(['NEW', 'USED', 'CERTIFIED']),
  price,
  msrp: price,
  status: z.enum(['AVAILABLE', 'RESERVED', 'SOLD', 'IN_TRANSIT', 'UNAVAILABLE']),
  features: z.array(optionalText(80)).max(50),
};

/** 17 characters, no I, O or Q (ISO 3779). Stored uppercase. */
const vin = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-HJ-NPR-Z0-9]{17}$/, 'A VIN has 17 letters and digits, without I, O or Q');

export const createVehicleSchema = z.object({
  vin,
  year: vehicleFields.year,
  make: vehicleFields.make,
  model: vehicleFields.model,
  condition: vehicleFields.condition,
  stockNumber: vehicleFields.stockNumber.optional(),
  trim: vehicleFields.trim.optional(),
  bodyStyle: vehicleFields.bodyStyle.optional(),
  exteriorColor: vehicleFields.exteriorColor.optional(),
  interiorColor: vehicleFields.interiorColor.optional(),
  mileage: vehicleFields.mileage.optional(),
  price: vehicleFields.price.optional(),
  msrp: vehicleFields.msrp.optional(),
  status: vehicleFields.status.default('AVAILABLE'),
  features: vehicleFields.features.default([]),
});

/** Required fields can change but not be cleared; optional ones accept null to clear. */
export const updateVehicleSchema = z
  .object({
    year: vehicleFields.year,
    make: vehicleFields.make,
    model: vehicleFields.model,
    condition: vehicleFields.condition,
    status: vehicleFields.status,
    features: vehicleFields.features,
    stockNumber: vehicleFields.stockNumber.nullable(),
    trim: vehicleFields.trim.nullable(),
    bodyStyle: vehicleFields.bodyStyle.nullable(),
    exteriorColor: vehicleFields.exteriorColor.nullable(),
    interiorColor: vehicleFields.interiorColor.nullable(),
    mileage: vehicleFields.mileage.nullable(),
    price: vehicleFields.price.nullable(),
    msrp: vehicleFields.msrp.nullable(),
  })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update');

/** `null` removes the floor. */
export const floorPriceSchema = z.object({ floorPrice: price.positive().nullable() }).strict();

export type FloorPriceInput = z.infer<typeof floorPriceSchema>;
export type CreateVehicleInput = z.infer<typeof createVehicleSchema>;
export type UpdateVehicleInput = z.infer<typeof updateVehicleSchema>;
