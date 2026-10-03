import { z } from 'zod';
import { toMinutes } from './scheduling-mapping.js';

const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM (24-hour)');

const dayHours = z
  .object({ weekday: z.number().int().min(1).max(7), opensAt: clock, closesAt: clock })
  .refine(
    (day) => toMinutes(day.opensAt) < toMinutes(day.closesAt),
    'Closing must be after opening',
  );

const departmentHours = z
  .array(dayHours)
  .max(7)
  .refine(
    (days) => new Set(days.map((day) => day.weekday)).size === days.length,
    'Each weekday at most once',
  );

const typeRules = z.object({
  durationMinutes: z.number().int().min(15).max(480),
  capacity: z.number().int().min(1).max(50),
  stepMinutes: z.number().int().min(5).max(120),
});

export const updateSchedulingSchema = z
  .object({
    hours: z.object({ SALES: departmentHours, SERVICE: departmentHours }).strict(),
    appointmentTypes: z
      .object({ SALES_VISIT: typeRules, TEST_DRIVE: typeRules, SERVICE: typeRules })
      .strict(),
  })
  .strict();

export type UpdateSchedulingInput = z.infer<typeof updateSchedulingSchema>;
