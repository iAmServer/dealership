import { AI_MODELS } from '@dealership/config';
import { z } from 'zod';

export const updateAISettingsSchema = z
  .object({
    model: z.enum(AI_MODELS),
    temperature: z.number().min(0).max(1),
    maxOutputTokens: z.number().int().min(50).max(4000),
  })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update');

export type UpdateAISettingsInput = z.infer<typeof updateAISettingsSchema>;
