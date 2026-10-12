import { normalizePhone } from '@dealership/config';
import { z } from 'zod';

export const startChatSchema = z
  .object({
    widgetKey: z.string().trim().min(8).max(100),
    locale: z.enum(['en', 'fr-CA']).optional(),
  })
  .strict();

export const sendChatMessageSchema = z
  .object({ content: z.string().trim().min(1).max(2000) })
  .strict();

export const updateChatWidgetSchema = z
  .object({
    allowedOrigins: z
      .array(
        z
          .string()
          .trim()
          .regex(/^https?:\/\/[^/\s]+$/i, 'An origin like https://www.example.com (no path)')
          .transform((origin) => origin.toLowerCase()),
      )
      .max(20),
    enabled: z.boolean(),
    mode: z.enum(['CHAT', 'CALL', 'ASK']),
    callNumber: z
      .string()
      .trim()
      .transform((phone, ctx) => {
        const normalized = normalizePhone(phone);
        if (!normalized) ctx.addIssue({ code: 'custom', message: 'A 10-digit phone number' });
        return normalized ?? phone;
      })
      .nullable(),
    color: z
      .string()
      .regex(/^#[0-9a-f]{6}$/i, 'A colour like #b4142d')
      .transform((c) => c.toLowerCase()),
    position: z.enum(['RIGHT', 'LEFT']),
  })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update');

export const widgetConfigQuerySchema = z.object({ key: z.string().trim().min(8).max(100) });

export type StartChatInput = z.infer<typeof startChatSchema>;
export type SendChatMessageInput = z.infer<typeof sendChatMessageSchema>;
export type UpdateChatWidgetInput = z.infer<typeof updateChatWidgetSchema>;
