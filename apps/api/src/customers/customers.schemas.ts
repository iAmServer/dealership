import { normalizeEmail, normalizePhone } from '@dealership/config';
import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';

export const customerListSchema = pageQuerySchema.extend({
  search: z.string().trim().min(1).max(100).optional(),
});

export type CustomerListParams = z.infer<typeof customerListSchema>;

const name = z.string().trim().min(1).max(80);
const email = z.string().transform(normalizeEmail).pipe(z.email().max(254));
/** North American numbers only, stored as +1XXXXXXXXXX. */
const phone = z
  .string()
  .max(30)
  .transform((value, ctx) => {
    const normalized = normalizePhone(value);
    if (!normalized)
      ctx.addIssue({ code: 'custom', message: 'Enter a 10-digit North American phone number' });
    return normalized ?? z.NEVER;
  });
const locale = z.enum(['en', 'fr-CA']);

export const customerLookupSchema = z
  .object({ email: email.optional(), phone: phone.optional() })
  .refine((value) => value.email || value.phone, 'Give an email or a phone number');

export const createCustomerSchema = z.object({
  firstName: name,
  lastName: name,
  email: email.optional(),
  phone: phone.optional(),
  preferredLocale: locale.default('en'),
});

export const updateCustomerSchema = z
  .object({
    firstName: name,
    lastName: name,
    email: email.nullable(),
    phone: phone.nullable(),
    preferredLocale: locale,
  })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update');

export type CustomerLookupInput = z.infer<typeof customerLookupSchema>;
export type CreateCustomerInput = z.infer<typeof createCustomerSchema>;
export type UpdateCustomerInput = z.infer<typeof updateCustomerSchema>;
