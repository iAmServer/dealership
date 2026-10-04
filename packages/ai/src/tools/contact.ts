import { normalizeEmail, normalizePhone } from '@dealership/config';
import { z } from 'zod';

/** Contact details as the model sends them, normalized the way the CRM stores them. */
export const name = z.string().trim().min(1).max(80);
const email = z
  .string()
  .max(254)
  .transform(normalizeEmail)
  .pipe(z.email('Not a valid email address'));
/** North American numbers. */
const phone = z
  .string()
  .max(30)
  .transform((value, ctx) => {
    const normalized = normalizePhone(value);
    if (!normalized) ctx.addIssue({ code: 'custom', message: 'Not a 10-digit phone number' });
    return normalized ?? z.NEVER;
  });

export const contact = { email: email.optional(), phone: phone.optional() };
export const optionalName = { firstName: name.optional(), lastName: name.optional() };
export const hasContact = (value: { email?: string; phone?: string }) =>
  Boolean(value.email || value.phone);
