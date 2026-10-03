import { AI_PROVIDERS } from '@dealership/config';
import { z } from 'zod';

export const updateAISettingsSchema = z
  .object({
    provider: z.enum(AI_PROVIDERS.map((provider) => provider.id) as [string, ...string[]]),
    model: z.string().trim().min(1).max(100),
    temperature: z.number().min(0).max(1),
    maxOutputTokens: z.number().int().min(50).max(4000),
  })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update');

export type UpdateAISettingsInput = z.infer<typeof updateAISettingsSchema>;
