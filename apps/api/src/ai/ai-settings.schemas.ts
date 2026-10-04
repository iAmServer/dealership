import { AI_PROVIDERS, MODEL_AGENTS } from '@dealership/config';
import { z } from 'zod';

const providerSchema = z.enum(AI_PROVIDERS.map((provider) => provider.id) as [string, ...string[]]);
const modelSchema = z.string().trim().min(1).max(100);

/** `null` clears an agent's override so it follows the default again. */
const agentOverrideSchema = z
  .object({ provider: providerSchema, model: modelSchema })
  .strict()
  .nullable();

export const updateAISettingsSchema = z
  .object({
    provider: providerSchema,
    model: modelSchema,
    temperature: z.number().min(0).max(1),
    maxOutputTokens: z.number().int().min(50).max(4000),
    agentModels: z.partialRecord(z.enum(MODEL_AGENTS), agentOverrideSchema),
    backup: agentOverrideSchema,
    singleModel: z.boolean(),
  })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update');

export type UpdateAISettingsInput = z.infer<typeof updateAISettingsSchema>;
