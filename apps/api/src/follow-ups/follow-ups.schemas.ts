import { FOLLOW_UP_TRIGGERS } from '@dealership/config';
import { z } from 'zod';

const template = z
  .object({ subject: z.string().trim().max(150), body: z.string().trim().min(1).max(480) })
  .strict();

export const followUpTriggerSchema = z.enum(FOLLOW_UP_TRIGGERS);

export const updateFollowUpRuleSchema = z
  .object({
    enabled: z.boolean(),
    delayMinutes: z
      .number()
      .int()
      .min(0)
      .max(30 * 24 * 60),
    maxAttempts: z.number().int().min(1).max(5),
    channel: z.enum(['SMS', 'EMAIL']),
    useAssistant: z.boolean(),
    /** `null` goes back to the default templates. */
    templates: z.object({ en: template, 'fr-CA': template }).partial().strict().nullable(),
  })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update');

export type UpdateFollowUpRuleInput = z.infer<typeof updateFollowUpRuleSchema>;
