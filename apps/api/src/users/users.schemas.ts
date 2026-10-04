import { normalizeEmail } from '@dealership/config';
import { z } from 'zod';

const role = z.enum([
  'DEALERSHIP_ADMIN',
  'SALES_MANAGER',
  'SALES_AGENT',
  'SERVICE_MANAGER',
  'SERVICE_ADVISOR',
  'FINANCE_USER',
]);
const name = z.string().trim().min(1).max(80);
const locale = z.enum(['en', 'fr-CA']);

/** The admin sets a first password and shares it; the user can't be a super admin. */
export const createUserSchema = z.object({
  email: z.string().transform(normalizeEmail).pipe(z.email().max(254)),
  firstName: name,
  lastName: name,
  role,
  locale: locale.default('en'),
  password: z.string().min(12, 'Use at least 12 characters').max(128),
});

export const updateUserSchema = z
  .object({ firstName: name, lastName: name, role, locale, isActive: z.boolean() })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update');

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
