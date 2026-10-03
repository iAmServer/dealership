import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';

export const appointmentListSchema = pageQuerySchema.extend({
  type: z.enum(['SALES_VISIT', 'TEST_DRIVE', 'SERVICE']).optional(),
  status: z.enum(['SCHEDULED', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW']).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
});

export type AppointmentListParams = z.infer<typeof appointmentListSchema>;
