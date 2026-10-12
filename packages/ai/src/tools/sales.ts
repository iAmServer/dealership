import { z } from 'zod';
import { APPOINTMENT_TOOLS } from './appointments.js';
import { contact, hasContact, name } from './contact.js';
import { defineTool } from './define-tool.js';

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

const frequency = z.enum(['weekly', 'biweekly', 'monthly']);
const shortText = z.string().trim().min(1).max(300);

/** What the sales agent learned, as a note staff can read in either language. */
export function salesProfileNote(fields: {
  vehicleInterest?: string;
  budget?: number;
  paymentTarget?: { amount: number; frequency: string };
  payFrequency?: string;
  downPayment?: number;
  tradeIn?: string;
  creditTier?: string;
  timeline?: string;
  objections?: string[];
}): string | undefined {
  const parts = [
    fields.vehicleInterest && `Interested in: ${fields.vehicleInterest}`,
    fields.budget !== undefined && `Budget: $${fields.budget}`,
    fields.paymentTarget &&
      `Payment target: $${fields.paymentTarget.amount} ${fields.paymentTarget.frequency}`,
    fields.payFrequency && `Paid: ${fields.payFrequency}`,
    fields.downPayment !== undefined && `Down: $${fields.downPayment}`,
    fields.tradeIn && `Trade: ${fields.tradeIn}`,
    fields.creditTier && `Credit (self-reported): ${fields.creditTier}`,
    fields.timeline && `Timeline: ${fields.timeline}`,
    fields.objections?.length && `Objections: ${fields.objections.join('; ')}`,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : undefined;
}

export const updateLead = defineTool({
  name: 'updateLead',
  description:
    'Save what you learn as you go: name and contact, vehicle of interest, budget or payment target, how often they are paid, down payment, trade-in, self-reported credit, timeline and objections. With a first and last name plus an email or phone it creates the lead if there is none. Saving details never ends the conversation: keep helping the customer after it. Set status QUALIFIED once you know what they want and how to reach them.',
  input: z
    .object({
      firstName: name.optional(),
      lastName: name.optional(),
      ...contact,
      status: z.enum(['QUALIFIED']).optional(),
      vehicleId: id.optional(),
      vehicleInterest: shortText.optional(),
      budget: z.number().positive().max(10_000_000).optional().describe('Total budget in CAD'),
      paymentTarget: z.object({ amount: z.number().positive().max(100_000), frequency }).optional(),
      payFrequency: frequency.optional().describe('How often the customer gets paid'),
      downPayment: z.number().nonnegative().max(10_000_000).optional(),
      tradeIn: shortText.optional().describe('Year, make, model and km of their trade'),
      creditTier: z.enum(['excellent', 'good', 'fair', 'rebuild']).optional(),
      timeline: shortText.optional(),
      objections: z.array(shortText).max(10).optional(),
      note: z.string().trim().min(1).max(1000).optional(),
    })
    .refine((value) => Object.keys(value).length > 0, 'Nothing to update'),
  handler: async (input, { context, services, remember }) => {
    const { firstName, lastName, email, phone, status, vehicleId, note, ...profile } = input;
    const notes = [salesProfileNote(profile), note].filter(Boolean).join(' · ') || undefined;
    if (!context.leadId && firstName && lastName && hasContact({ email, phone })) {
      const lead = await services.leads.capture(context, {
        firstName,
        lastName,
        email,
        phone,
        vehicleId,
        notes,
      });
      remember({ customerId: lead.customerId, leadId: lead.leadId });
      return { leadId: lead.leadId, status: lead.status, created: lead.created };
    }
    const lead = await services.leads.update(context, { status, vehicleId, note: notes });
    // No lead yet and no contact to create one: what was learned stays in the conversation.
    if (!lead) return { saved: false, keptInConversation: true };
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
