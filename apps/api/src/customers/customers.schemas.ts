import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';

export const customerListSchema = pageQuerySchema.extend({
  search: z.string().trim().min(1).max(100).optional(),
});

export type CustomerListParams = z.infer<typeof customerListSchema>;
