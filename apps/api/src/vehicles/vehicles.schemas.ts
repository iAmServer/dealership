import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';

export const vehicleListSchema = pageQuerySchema.extend({
  search: z.string().trim().min(1).max(100).optional(),
  condition: z.enum(['NEW', 'USED', 'CERTIFIED']).optional(),
  status: z.enum(['AVAILABLE', 'RESERVED', 'SOLD', 'IN_TRANSIT', 'UNAVAILABLE']).optional(),
});

export type VehicleListParams = z.infer<typeof vehicleListSchema>;
