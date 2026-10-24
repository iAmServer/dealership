import { z } from 'zod';

const money = z.number().nonnegative().max(100_000);

export const updateClosingSettingsSchema = z
  .object({
    creditApplicationUrl: z
      .string()
      .trim()
      .url()
      .max(500)
      .refine((url) => url.startsWith('https://'), 'Must be an https:// link')
      .nullable(),
    deliveryEnabled: z.boolean(),
    deliveryFee: money.nullable(),
    deliveryArea: z.string().trim().min(1).max(200).nullable(),
  })
  .partial()
  .strict();

export const protectionProductSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    description: z.string().trim().max(500).nullable().optional(),
    price: money,
    active: z.boolean().optional(),
    sortOrder: z.number().int().min(0).max(1000).optional(),
  })
  .strict();

export const updateProtectionProductSchema = protectionProductSchema.partial().strict();

export type UpdateClosingSettingsInput = z.infer<typeof updateClosingSettingsSchema>;
export type ProtectionProductInput = z.infer<typeof protectionProductSchema>;
export type UpdateProtectionProductInput = z.infer<typeof updateProtectionProductSchema>;
