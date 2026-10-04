import { z } from 'zod';
import { APPOINTMENT_TOOLS } from './appointments.js';
import { contact, hasContact, name } from './contact.js';
import { defineTool, ToolError } from './define-tool.js';

const id = z.string().trim().min(1).max(64);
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
      wantsQuote: z
        .boolean()
        .optional()
        .describe('True when the customer asked for a price quote on a vehicle.'),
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
  recordTradeIn,
  ...APPOINTMENT_TOOLS,
];
