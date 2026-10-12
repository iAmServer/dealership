import type { InventoryFilters, Vehicle, VehicleStatus } from '@dealership/types';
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
    "Search the dealership's current vehicle inventory. Use it for any question about which vehicles, trims, prices or colours are in stock. All filters are optional and combined; text filters ignore case (model 'Rogue', bodyStyle 'SUV'). By default only vehicles for sale now or arriving soon are returned. When nothing matches, it returns the nearest matches as suggestions (and what was relaxed): offer those.",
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
    const search = (wanted: InventoryFilters) =>
      services.inventory.search(context, {
        ...wanted,
        status: includeUnavailable ? undefined : SELLABLE_STATUSES,
        limit: limit ?? 5,
      });
    const vehicles = await search(filters);
    if (vehicles.length)
      return { count: vehicles.length, vehicles: vehicles.map((v) => vehicleForAgent(v)) };
    // Nothing matches: not an error. Offer the nearest matches, saying what was relaxed.
    for (const { relaxed, filters: nearer } of relaxations(filters)) {
      const suggestions = await search(nearer);
      if (suggestions.length)
        return {
          count: 0,
          vehicles: [],
          suggestions: suggestions.map((v) => vehicleForAgent(v)),
          relaxed,
        };
    }
    return { count: 0, vehicles: [], suggestions: [] };
  },
});

/**
 * Nearer searches for when nothing matches, in order: drop price, year and mileage
 * limits; then the exact model and trim (same make or body style); then everything
 * but the body style. Only steps that change something.
 */
function relaxations(
  filters: InventoryFilters,
): { relaxed: string[]; filters: InventoryFilters }[] {
  const { priceMin, priceMax, yearMin, yearMax, mileageMax, model, trim, features, ...rest } =
    filters;
  const steps: { relaxed: string[]; filters: InventoryFilters }[] = [];
  const limits = { priceMin, priceMax, yearMin, yearMax, mileageMax };
  const dropped = Object.keys(limits).filter(
    (key) => limits[key as keyof typeof limits] !== undefined,
  );
  if (dropped.length) steps.push({ relaxed: dropped, filters: { ...rest, model, trim, features } });
  if (model || trim || features)
    steps.push({ relaxed: [...dropped, 'model', 'trim', 'features'], filters: rest });
  if (filters.bodyStyle && (filters.make || filters.condition))
    steps.push({
      relaxed: ['everything but body style'],
      filters: { bodyStyle: filters.bodyStyle },
    });
  return steps;
}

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
