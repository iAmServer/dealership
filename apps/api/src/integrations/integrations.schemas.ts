import { INTEGRATION_PROVIDERS, INTEGRATION_SIDES } from '@dealership/config';
import { z } from 'zod';

export const integrationSideSchema = z.enum(INTEGRATION_SIDES);

/** A CRM field or stage name: letters, digits, `_`, `-` and spaces (no markup or queries). */
const crmName = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[\w\- ]+$/);

export const crmFieldMappingSchema = z
  .object({
    leadStatus: z
      .partialRecord(
        z.enum(['NEW', 'CONTACTED', 'QUALIFIED', 'APPOINTMENT_SET', 'WON', 'LOST']),
        crmName,
      )
      .optional(),
    vehicleField: crmName.optional(),
    automotiveCloud: z.boolean().optional(),
    pipeline: crmName.optional(),
  })
  .strict();

export const updateIntegrationSchema = z
  .object({
    provider: z.enum(INTEGRATION_PROVIDERS.map((p) => p.id) as [string, ...string[]]),
    /** Omitted or empty fields keep their saved value. */
    credentials: z.record(z.string(), z.string().trim().max(2000)).optional(),
    fieldMapping: crmFieldMappingSchema.optional(),
  })
  .strict()
  .transform((value) => ({
    ...value,
    credentials:
      value.credentials &&
      Object.fromEntries(Object.entries(value.credentials).filter(([, v]) => v !== '')),
  }));

export type UpdateIntegrationInput = z.infer<typeof updateIntegrationSchema>;

export const updateLeadDeliverySchema = z
  .object({ adfEmail: z.email().max(254).nullable() })
  .strict();
