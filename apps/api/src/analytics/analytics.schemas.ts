import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';

export const overviewSchema = z.object({
  days: z.coerce.number().int().min(1).max(90).default(7),
});

export const aiRunListSchema = pageQuerySchema.extend({
  status: z.enum(['RUNNING', 'SUCCEEDED', 'FAILED']).optional(),
  agent: z.enum(['ORCHESTRATOR', 'SALES', 'SERVICE', 'RECEPTION', 'FOLLOW_UP']).optional(),
  conversationId: z.string().min(1).max(64).optional(),
});

export type OverviewParams = z.infer<typeof overviewSchema>;
export type AIRunListParams = z.infer<typeof aiRunListSchema>;
