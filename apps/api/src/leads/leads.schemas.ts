import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';

export const leadListSchema = pageQuerySchema.extend({
  status: z
    .enum(['NEW', 'CONTACTED', 'QUALIFIED', 'APPOINTMENT_SET', 'DEAL_AGREED', 'WON', 'LOST'])
    .optional(),
  source: z
    .enum(['WEB_CHAT', 'SMS', 'VOICE', 'WEBSITE_FORM', 'PHONE', 'WALK_IN', 'REFERRAL', 'OTHER'])
    .optional(),
  assignedUserId: z.string().min(1).max(64).optional(),
  customerId: z.string().min(1).max(64).optional(),
});

export type LeadListParams = z.infer<typeof leadListSchema>;

const id = z.string().min(1).max(64);
const notes = z.string().trim().min(1).max(2000);

export const createLeadSchema = z.object({
  customerId: id,
  source: z.enum([
    'WEB_CHAT',
    'SMS',
    'VOICE',
    'WEBSITE_FORM',
    'PHONE',
    'WALK_IN',
    'REFERRAL',
    'OTHER',
  ]),
  vehicleId: id.optional(),
  assignedUserId: id.optional(),
  notes: notes.optional(),
});

export const updateLeadSchema = z
  .object({
    status: z.enum([
      'NEW',
      'CONTACTED',
      'QUALIFIED',
      'APPOINTMENT_SET',
      'DEAL_AGREED',
      'WON',
      'LOST',
    ]),
    vehicleId: id.nullable(),
    assignedUserId: id.nullable(),
    notes: notes.nullable(),
  })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update');

export const addLeadNoteSchema = z.object({ note: notes });

export type CreateLeadInput = z.infer<typeof createLeadSchema>;
export type UpdateLeadInput = z.infer<typeof updateLeadSchema>;
