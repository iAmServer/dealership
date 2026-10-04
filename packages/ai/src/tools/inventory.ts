import type { Vehicle, VehicleStatus } from '@dealership/types';
import { z } from 'zod';
import { defineTool, ToolError } from './define-tool.js';

/** What a customer can buy or reserve now. Reserved, sold and unavailable vehicles need `includeUnavailable`. */
export const SELLABLE_STATUSES: VehicleStatus[] = ['AVAILABLE', 'IN_TRANSIT'];
const MAX_FEATURES = 12;

/**
 * The vehicle as the model sees it: no tenant or provider fields. `availableNow`
 * is the only statement of availability the agent may make (SPEC §28).
 */
export function vehicleForAgent(vehicle: Vehicle, detailed = false) {
  return {
    id: vehicle.id,
    stockNumber: vehicle.stockNumber,
    year: vehicle.year,
    make: vehicle.make,
    model: vehicle.model,
    trim: vehicle.trim,
    bodyStyle: vehicle.bodyStyle,
    condition: vehicle.condition,
    status: vehicle.status,
    availableNow: vehicle.status === 'AVAILABLE',
    price: vehicle.price,
    msrp: vehicle.msrp,
    mileage: vehicle.mileage,
    exteriorColor: vehicle.exteriorColor,
    ...(detailed
      ? { vin: vehicle.vin, interiorColor: vehicle.interiorColor, features: vehicle.features }
      : { features: vehicle.features.slice(0, MAX_FEATURES) }),
  };
}

const text = z.string().trim().min(1).max(80);
const year = z.number().int().min(1950).max(2100);
const amount = z.number().nonnegative().max(10_000_000);
const vehicleId = z.string().trim().min(1).max(64);

/** Live dealership inventory (SPEC §8, §18): never answered from documents. */
export const searchInventory = defineTool({
  name: 'searchInventory',
  description:
    "Search the dealership's current vehicle inventory. Use it for any question about which vehicles, trims, prices or colours are in stock. All filters are optional and combined; text filters ignore case (model 'Rogue', bodyStyle 'SUV'). By default only vehicles for sale now or arriving soon are returned.",
  input: z.object({
    make: text.optional(),
    model: text.optional(),
    trim: text.optional(),
    bodyStyle: text.optional(),
    yearMin: year.optional(),
    yearMax: year.optional(),
    priceMin: amount.optional(),
    priceMax: amount.optional().describe('Budget ceiling in CAD'),
    mileageMax: z.number().int().nonnegative().optional(),
    condition: z
      .array(z.enum(['NEW', 'USED', 'CERTIFIED']))
      .min(1)
      .optional(),
    features: z.array(text).min(1).max(10).optional().describe('Every listed feature is required'),
    includeUnavailable: z
      .boolean()
      .optional()
      .describe('Also return reserved, sold and unavailable vehicles (default false)'),
    limit: z.number().int().min(1).max(10).optional().describe('Default 5'),
  }),
  handler: async ({ includeUnavailable, limit, ...filters }, { context, services }) => {
    const vehicles = await services.inventory.search(context, {
      ...filters,
      status: includeUnavailable ? undefined : SELLABLE_STATUSES,
      limit: limit ?? 5,
    });
    return {
      count: vehicles.length,
      vehicles: vehicles.map((vehicle) => vehicleForAgent(vehicle)),
    };
  },
});

export const getVehicle = defineTool({
  name: 'getVehicle',
  description:
    'Get the full details of one inventory vehicle by its id (from searchInventory), including its current status. Check availableNow before saying a vehicle can be bought.',
  input: z.object({ vehicleId }),
  handler: async ({ vehicleId }, { context, services }) => {
    const vehicle = await services.inventory.get(context, vehicleId);
    if (!vehicle) throw new ToolError('VEHICLE_NOT_FOUND');
    return vehicleForAgent(vehicle, true);
  },
});

export const compareVehicles = defineTool({
  name: 'compareVehicles',
  description:
    'Compare 2 to 4 inventory vehicles side by side by their ids (from searchInventory): price, trim, mileage, colours and which features each has.',
  input: z.object({
    vehicleIds: z
      .array(vehicleId)
      .min(2)
      .max(4)
      .refine((ids) => new Set(ids).size === ids.length, 'Vehicle ids must be different'),
  }),
  handler: async ({ vehicleIds }, { context, services }) => {
    const comparison = await services.inventory.compare(context, vehicleIds);
    if (!comparison) throw new ToolError('VEHICLE_NOT_FOUND');
    return {
      vehicles: comparison.vehicles.map((vehicle) => vehicleForAgent(vehicle)),
      differences: comparison.attributes.filter((row) => row.differs),
      features: comparison.features.filter((row) => row.present.some((has) => !has)),
    };
  },
});

export const INVENTORY_TOOLS_LIST = [searchInventory, getVehicle, compareVehicles];
