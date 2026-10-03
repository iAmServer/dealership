import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';

const id = z.string().min(1).max(64);
const status = z.enum(['OPEN', 'IN_PROGRESS', 'AWAITING_CUSTOMER', 'COMPLETED', 'CANCELLED']);
const category = z.string().trim().min(1).max(80);
const description = z.string().trim().min(1).max(4000);
/** Free-form but bounded: symptoms are collected by the Service Agent, not typed by staff. */
const symptoms = z
  .record(z.string().max(80), z.unknown())
  .refine((value) => JSON.stringify(value).length <= 8000, 'Symptoms are too large');

export const serviceRequestListSchema = pageQuerySchema.extend({
  status: status.optional(),
  customerId: id.optional(),
});

export const createServiceRequestSchema = z.object({
  customerId: id,
  customerVehicleId: id.optional(),
  category: category.optional(),
  description,
  symptoms: symptoms.optional(),
});

export const updateServiceRequestSchema = z
  .object({ status, category: category.nullable(), description })
  .partial()
  .strict()
  .refine((value) => Object.keys(value).length > 0, 'Nothing to update');

export const serviceHistorySchema = z
  .object({ customerVehicleId: id.optional(), customerId: id.optional() })
  .refine(
    (value) => Boolean(value.customerVehicleId) !== Boolean(value.customerId),
    'Give either customerVehicleId or customerId',
  );

export type ServiceRequestListParams = z.infer<typeof serviceRequestListSchema>;
export type CreateServiceRequestInput = z.infer<typeof createServiceRequestSchema>;
export type UpdateServiceRequestInput = z.infer<typeof updateServiceRequestSchema>;
export type ServiceHistoryQuery = z.infer<typeof serviceHistorySchema>;
