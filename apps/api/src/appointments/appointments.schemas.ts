import { z } from 'zod';
import { pageQuerySchema } from '../common/pagination.js';

export const appointmentListSchema = pageQuerySchema.extend({
  type: z.enum(['SALES_VISIT', 'TEST_DRIVE', 'SERVICE']).optional(),
  status: z.enum(['SCHEDULED', 'CONFIRMED', 'COMPLETED', 'CANCELLED', 'NO_SHOW']).optional(),
  from: z.iso.datetime({ offset: true }).optional(),
  to: z.iso.datetime({ offset: true }).optional(),
  customerId: z.string().min(1).max(64).optional(),
});

export type AppointmentListParams = z.infer<typeof appointmentListSchema>;

const appointmentType = z.enum(['SALES_VISIT', 'TEST_DRIVE', 'SERVICE']);
const instant = z.iso.datetime({ offset: true });
const id = z.string().min(1).max(64);

export const availabilitySchema = z.object({
  type: appointmentType,
  from: instant,
  to: instant,
  durationMinutes: z.coerce.number().int().min(15).max(480).optional(),
});

export const bookAppointmentSchema = z
  .object({
    customerId: id,
    type: appointmentType,
    startsAt: instant,
    durationMinutes: z.number().int().min(15).max(480).optional(),
    vehicleId: id.optional(),
    customerVehicleId: id.optional(),
    leadId: id.optional(),
    notes: z.string().trim().min(1).max(2000).optional(),
  })
  .refine((value) => value.type !== 'TEST_DRIVE' || value.vehicleId, {
    message: 'A test drive needs the vehicle',
    path: ['vehicleId'],
  });

export const rescheduleSchema = z.object({ startsAt: instant });
export const outcomeSchema = z.object({ status: z.enum(['CONFIRMED', 'COMPLETED', 'NO_SHOW']) });
export const cancelSchema = z.object({ reason: z.string().trim().min(1).max(500).optional() });

export type OutcomeInput = z.infer<typeof outcomeSchema>;
export type AvailabilityInput = z.infer<typeof availabilitySchema>;
export type BookAppointmentInput = z.infer<typeof bookAppointmentSchema>;
