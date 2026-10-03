import { z } from 'zod';

const csv = <T extends z.ZodType<unknown, string>>(item: T) =>
  z
    .string()
    .transform((value) =>
      value
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean),
    )
    .pipe(z.array(item).min(1));

const text = z.string().trim().min(1).max(80);
const amount = z.coerce.number().nonnegative().max(10_000_000);
const year = z.coerce.number().int().min(1950).max(2100);

/** Query string for GET /inventory/search. List values are comma-separated. */
export const inventorySearchSchema = z.object({
  make: text.optional(),
  model: text.optional(),
  trim: text.optional(),
  bodyStyle: text.optional(),
  yearMin: year.optional(),
  yearMax: year.optional(),
  priceMin: amount.optional(),
  priceMax: amount.optional(),
  mileageMax: z.coerce.number().int().nonnegative().optional(),
  condition: csv(z.enum(['NEW', 'USED', 'CERTIFIED'])).optional(),
  status: csv(z.enum(['AVAILABLE', 'RESERVED', 'SOLD', 'IN_TRANSIT', 'UNAVAILABLE'])).optional(),
  features: csv(text).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const compareSchema = z.object({
  ids: csv(z.string().min(1).max(64))
    .refine((ids) => ids.length >= 2 && ids.length <= 4, 'Compare between 2 and 4 vehicles')
    .refine((ids) => new Set(ids).size === ids.length, 'Vehicle ids must be different'),
});
