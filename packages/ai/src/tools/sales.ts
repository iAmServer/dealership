import { normalizeEmail, normalizePhone } from '@dealership/config';
import { z } from 'zod';
import { defineTool, ToolError } from './define-tool.js';

const id = z.string().trim().min(1).max(64);
const name = z.string().trim().min(1).max(80);
const email = z
  .string()
  .max(254)
  .transform(normalizeEmail)
  .pipe(z.email('Not a valid email address'));
/** North American numbers, as the CRM stores them. */
const phone = z
  .string()
  .max(30)
  .transform((value, ctx) => {
    const normalized = normalizePhone(value);
    if (!normalized) ctx.addIssue({ code: 'custom', message: 'Not a 10-digit phone number' });
    return normalized ?? z.NEVER;
  });
const contact = { email: email.optional(), phone: phone.optional() };
const hasContact = (value: { email?: string; phone?: string }) =>
  Boolean(value.email || value.phone);
const salesAppointment = z.enum(['TEST_DRIVE', 'SALES_VISIT']);

/**
 * Recognizes a returning customer by the email or phone they gave. Says only
 * whether they were found: the person chatting is unverified, so nothing on file
 * is ever read back to them.
 */
export const findCustomer = defineTool({
  name: 'findCustomer',
  description:
    'Check whether the customer is already on file, using the email or phone number they gave you. Returns only found true or false; never claim to know anything else about them.',
  input: z.object(contact).refine(hasContact, 'Give an email or a phone number'),
  handler: async (input, { context, services, remember }) => {
    const found = await services.customers.identify(context, input);
    if (found && !context.customerId) remember({ customerId: found.customerId });
    return { found: Boolean(found) };
  },
});

export const createLead = defineTool({
  name: 'createLead',
  description:
    "Save the customer's interest for the sales team once they agree to be contacted: first and last name, plus an email or phone number, the vehicle id if any, and a short note of what they want. If they already have an open lead it is updated instead of duplicated.",
  input: z
    .object({
      firstName: name,
      lastName: name,
      ...contact,
      vehicleId: id.optional(),
      notes: z.string().trim().min(1).max(1000).optional(),
    })
    .refine(hasContact, 'Give an email or a phone number'),
  handler: async (input, { context, services, remember }) => {
    const lead = await services.leads.capture(context, input);
    remember({ customerId: lead.customerId, leadId: lead.leadId });
    return { leadId: lead.leadId, status: lead.status, created: lead.created };
  },
});

export const updateLead = defineTool({
  name: 'updateLead',
  description:
    "Update the customer's open lead from this conversation: mark it QUALIFIED once you know what they want and how to reach them, change the vehicle of interest, or add a note. Appointments update the lead themselves.",
  input: z
    .object({
      status: z.enum(['QUALIFIED']).optional(),
      vehicleId: id.optional(),
      note: z.string().trim().min(1).max(1000).optional(),
    })
    .refine((value) => Object.keys(value).length > 0, 'Nothing to update'),
  handler: async (input, { context, services }) => {
    const lead = await services.leads.update(context, input);
    if (!lead) throw new ToolError('NO_OPEN_LEAD');
    return { leadId: lead.leadId, status: lead.status };
  },
});

/** Step 1 of booking: offer real open times, never invented ones. */
export const findAppointmentAvailability = defineTool({
  name: 'findAppointmentAvailability',
  description:
    "Find open test drive or sales visit times, starting from a date in the dealership's time zone (YYYY-MM-DD) for up to 7 days. Offer the customer a few of these times; never suggest a time that is not listed.",
  input: z.object({
    type: salesAppointment,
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
    'Book a test drive or sales visit at a startsAt returned by findAppointmentAvailability. Only call it after the customer explicitly confirmed that exact time (and, for a test drive, the vehicle). Needs the customer on file: use createLead first. Say it is booked only if this succeeds.',
  input: z
    .object({
      type: salesAppointment,
      startsAt: z.iso.datetime({ offset: true }),
      vehicleId: id.optional(),
      notes: z.string().trim().min(1).max(1000).optional(),
      customerConfirmed: z
        .literal(true)
        .describe('true only if the customer agreed to this exact time in their own words'),
    })
    .refine((value) => value.type !== 'TEST_DRIVE' || value.vehicleId, {
      message: 'A test drive needs the vehicle id',
      path: ['vehicleId'],
    }),
  handler: async ({ customerConfirmed: _confirmed, ...request }, { context, services }) => {
    if (!context.customerId) throw new ToolError('CUSTOMER_REQUIRED');
    return services.appointments.book(context, request);
  },
});

/**
 * Trade-in pre-screen (SPEC §13): collects facts for the appraiser. There is no
 * valuation tool, so the agent must never estimate a value.
 */
export const recordTradeIn = defineTool({
  name: 'recordTradeIn',
  description:
    "Record the details of the vehicle the customer wants to trade in, for the dealership's appraiser. It does not value the vehicle: never estimate or suggest a trade-in value.",
  input: z.object({
    year: z.number().int().min(1950).max(2100),
    make: name,
    model: name,
    trim: name.optional(),
    mileageKm: z.number().int().nonnegative().max(2_000_000).optional(),
    condition: z.enum(['EXCELLENT', 'GOOD', 'FAIR', 'POOR']).optional(),
    stillOwing: z.boolean().optional().describe('Whether a loan or lease is still being paid'),
    notes: z.string().trim().min(1).max(500).optional(),
  }),
  handler: async (tradeIn, { context, services }) => {
    const note = tradeInNote(tradeIn);
    const lead =
      context.leadId || context.customerId ? await services.leads.update(context, { note }) : null;
    return { recorded: true, savedToLead: Boolean(lead), valuation: null };
  },
});

/** Staff-facing, structured so it reads the same in either language. */
export function tradeInNote(tradeIn: {
  year: number;
  make: string;
  model: string;
  trim?: string;
  mileageKm?: number;
  condition?: string;
  stillOwing?: boolean;
  notes?: string;
}): string {
  const vehicle = [tradeIn.year, tradeIn.make, tradeIn.model, tradeIn.trim]
    .filter(Boolean)
    .join(' ');
  return [
    `Trade-in: ${vehicle}`,
    tradeIn.mileageKm !== undefined && `${tradeIn.mileageKm} km`,
    tradeIn.condition && `condition ${tradeIn.condition}`,
    tradeIn.stillOwing !== undefined && `owing: ${tradeIn.stillOwing ? 'yes' : 'no'}`,
    tradeIn.notes,
  ]
    .filter(Boolean)
    .join(' · ');
}

export const SALES_ACTION_TOOLS_LIST = [
  findCustomer,
  createLead,
  updateLead,
  findAppointmentAvailability,
  createAppointment,
  recordTradeIn,
];
