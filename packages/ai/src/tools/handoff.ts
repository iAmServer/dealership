import { z } from 'zod';
import { defineTool } from './define-tool.js';

/**
 * The agent asks for a person (SPEC §27). The orchestrator acts on a successful
 * call: it writes the handoff summary and hands the conversation to staff.
 */
export const requestHumanHandoff = defineTool({
  name: 'requestHumanHandoff',
  description:
    'Hand the conversation to a member of the dealership team. Use it when the customer asks for a person, complains, asks about financing approval or rates, needs a diagnosis or repair estimate only a technician can give (TECHNICIAN_REVIEW), the request is sensitive or unsupported, or you are not sure of the answer.',
  input: z.object({
    reason: z.enum([
      'CUSTOMER_REQUEST',
      'COMPLAINT',
      'FINANCE',
      'SENSITIVE',
      'UNCERTAIN',
      'UNSUPPORTED',
      'TECHNICIAN_REVIEW',
      'OTHER',
    ]),
    department: z.enum(['SALES', 'SERVICE', 'RECEPTION', 'FINANCE']).optional(),
  }),
  handler: async ({ reason, department }) => ({ accepted: true, reason, department }),
});
