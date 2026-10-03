import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';

export const leadListSchema = pageQuerySchema.extend({
  status: z.enum(['NEW', 'CONTACTED', 'QUALIFIED', 'APPOINTMENT_SET', 'WON', 'LOST']).optional(),
  source: z
    .enum(['WEB_CHAT', 'SMS', 'VOICE', 'WEBSITE_FORM', 'PHONE', 'WALK_IN', 'REFERRAL', 'OTHER'])
    .optional(),
  assignedUserId: z.string().min(1).max(64).optional(),
});

export type LeadListParams = z.infer<typeof leadListSchema>;
