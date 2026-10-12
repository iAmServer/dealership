import { z } from 'zod';
import { defineTool } from './define-tool.js';

/**
 * The agent asks for a person (SPEC §27). The orchestrator acts on a successful
 * call: it writes the handoff summary and hands the conversation to staff.
 * Only for the listed reasons: never because a few questions were asked or
 * contact details were collected.
 */
export const requestHumanHandoff = defineTool({
  name: 'requestHumanHandoff',
  description: [
    'Hand the conversation to a member of the dealership team. A last resort, ONLY for these reasons:',
    'CUSTOMER_REQUEST: the customer asks for a person.',
    'COMPLAINT: the customer is upset.',
    'EXISTING_PURCHASE: service, warranty or billing for a vehicle they already bought (sales agent).',
    'MANAGER_APPROVAL: applyDiscount returned needs_approval, or deal terms need a manager.',
    'FINANCE: a credit application, final contract or legal question. Not payment quotes: use calculatePayment.',
    'UNABLE_TO_ANSWER: you tried twice and your tools cannot answer.',
    'TECHNICIAN_REVIEW: a diagnosis or repair estimate only a technician can give (service agent).',
    'Never hand off because you asked a few questions or collected contact details.',
    'summary: everything learned, for the person taking over: vehicle(s), budget, payday frequency, quotes given, trade, credit tier, objections, next step agreed.',
    'customerMessage: what the customer reads, in their language: who will reach out, how (the contact they gave) and roughly when, from the dealership\'s hours (getDealershipInfo). E.g. "Done. Someone from our sales team will text you within the hour. We\'re open until 8 tonight."',
    'Before handing off because the customer asked for a person, get their name and a phone or email (updateLead) unless you already have them.',
  ].join('\n'),
  input: z.object({
    reason: z.enum([
      'CUSTOMER_REQUEST',
      'COMPLAINT',
      'EXISTING_PURCHASE',
      'MANAGER_APPROVAL',
      'FINANCE',
      'UNABLE_TO_ANSWER',
      'TECHNICIAN_REVIEW',
    ]),
    summary: z.string().trim().min(10).max(2000),
    customerMessage: z.string().trim().min(10).max(600).optional(),
    department: z.enum(['SALES', 'SERVICE', 'RECEPTION', 'FINANCE']).optional(),
  }),
  handler: async ({ reason, department }) => ({ accepted: true, reason, department }),
});
