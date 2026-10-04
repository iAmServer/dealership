import { AI_PROVIDERS } from '@dealership/config';
import { z } from 'zod';

export const aiKeyProviderSchema = z.enum(
  AI_PROVIDERS.map((provider) => provider.id) as [string, ...string[]],
);

export const saveAIKeySchema = z
  .object({ apiKey: z.string().trim().min(8).max(512).regex(/^\S+$/, 'No spaces') })
  .strict();

export type SaveAIKeyInput = z.infer<typeof saveAIKeySchema>;
