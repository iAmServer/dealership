import type { Vehicle as VehicleRow } from '@dealership/database';
import type { ChatVehicle, ToolResult } from '@dealership/types';

/** Inventory tools whose results are vehicles (`vehicleForAgent`, packages/ai). */
const INVENTORY_TOOLS = new Set(['searchInventory', 'getVehicle', 'compareVehicles']);
const MAX_CARDS = 5;

interface AgentVehicle {
  id: string;
  stockNumber?: string;
  year: number;
  model: string;
  trim?: string;
}

const isVehicle = (value: unknown): value is AgentVehicle =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as AgentVehicle).id === 'string' &&
  typeof (value as AgentVehicle).model === 'string';

function found(result: ToolResult): AgentVehicle[] {
  if (!result.ok || !INVENTORY_TOOLS.has(result.tool)) return [];
  const data = result.data as { vehicles?: unknown[]; suggestions?: unknown[] } | undefined;
  if (isVehicle(data)) return [data];
  return [...(data?.vehicles ?? []), ...(data?.suggestions ?? [])].filter(isVehicle);
}

const word = (text: string, term: string) =>
  new RegExp(
    `(^|[^\\p{L}\\p{N}])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`,
    'iu',
  ).test(text);

/**
 * The vehicles this turn's inventory tools found that the reply talks about: named by
 * stock number, or by year and model (and trim, when it has one). A search that found
 * five cars and a reply about one shows one card.
 */
export function mentionedVehicleIds(results: ToolResult[], reply: string): string[] {
  const ids: string[] = [];
  for (const vehicle of results.flatMap(found)) {
    if (ids.includes(vehicle.id)) continue;
    const named =
      (vehicle.stockNumber && word(reply, vehicle.stockNumber)) ||
      (word(reply, String(vehicle.year)) &&
        word(reply, vehicle.model) &&
        (!vehicle.trim || word(reply, vehicle.trim)));
    if (named) ids.push(vehicle.id);
  }
  return ids.slice(0, MAX_CARDS);
}

/** In the order the reply's tools found them; prices and photos as they are now. */
export function toChatVehicles(ids: string[], rows: VehicleRow[]): ChatVehicle[] {
  return ids.flatMap((id) => {
    const row = rows.find((candidate) => candidate.id === id);
    if (!row) return [];
    return [
      {
        id: row.id,
        year: row.year,
        make: row.make,
        model: row.model,
        trim: row.trim ?? undefined,
        condition: row.condition,
        price: row.price === null ? undefined : Number(row.price),
        mileage: row.mileage ?? undefined,
        images: row.images,
      },
    ];
  });
}
