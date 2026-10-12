import { z } from 'zod';
import { defineTool, ToolError } from './define-tool.js';

const id = z.string().trim().min(1).max(64);
const appointmentType = z.enum(['TEST_DRIVE', 'SALES_VISIT', 'SERVICE']);

/** Step 1 of booking: offer real open times, never invented ones. */
export const findAppointmentAvailability = defineTool({
  name: 'findAppointmentAvailability',
  description:
    "Find open times for a test drive, sales visit or service visit, starting from a date in the dealership's time zone (YYYY-MM-DD) for up to 7 days. Offer the customer a few of these times; never suggest a time that is not listed.",
  input: z.object({
    type: appointmentType,
    date: z.iso.date(),
    days: z.number().int().min(1).max(7).optional().describe('Default 3'),
  }),
  handler: async ({ type, date, days }, { context, services }) => {
    const slots = await services.appointments.availability(context, {
      type,
      date,
      days: days ?? 3,
    });
    return { count: slots.length, slots: slots.slice(0, 12) };
  },
});

/**
 * Step 2: book only the time the customer chose, after they confirmed it. Only a
 * successful result may be described as booked (SPEC §28).
 */
export const createAppointment = defineTool({
  name: 'createAppointment',
  description:
    'Book a test drive, sales visit (a trade appraisal or finance appointment is a SALES_VISIT with purpose APPRAISAL or FINANCE) or service visit at a startsAt returned by findAppointmentAvailability. Only call it after the customer explicitly confirmed that exact time (and, for a test drive, the vehicle). Needs the customer on file first: createLead for sales, createServiceRequest for service. Say it is booked only if this succeeds.',
  input: z
    .object({
      type: appointmentType,
      startsAt: z.iso.datetime({ offset: true }),
      vehicleId: id.optional(),
      purpose: z.enum(['APPRAISAL', 'FINANCE']).optional().describe('For a SALES_VISIT only'),
      notes: z.string().trim().min(1).max(1000).optional(),
      customerConfirmed: z
        .literal(true)
        .describe('true only if the customer agreed to this exact time in their own words'),
    })
    .refine((value) => value.type !== 'TEST_DRIVE' || value.vehicleId, {
      message: 'A test drive needs the vehicle id',
      path: ['vehicleId'],
    })
    .refine((value) => value.type === 'SALES_VISIT' || !value.purpose, {
      message: 'purpose is for a SALES_VISIT',
      path: ['purpose'],
    })
    .refine((value) => value.type !== 'SERVICE' || !value.vehicleId, {
      message:
        'vehicleId is an inventory vehicle; a service visit is for the customer’s own vehicle',
      path: ['vehicleId'],
    }),
  handler: async (
    { customerConfirmed: _confirmed, purpose, notes, ...request },
    { context, services },
  ) => {
    if (!context.customerId) throw new ToolError('CUSTOMER_REQUIRED');
    const label = purpose && (purpose === 'APPRAISAL' ? 'Trade appraisal' : 'Finance appointment');
    const allNotes = [label, notes].filter(Boolean).join(': ') || undefined;
    return services.appointments.book(context, { ...request, notes: allNotes });
  },
});

/** Shared by the sales and service agents. */
export const APPOINTMENT_TOOLS = [findAppointmentAvailability, createAppointment];
