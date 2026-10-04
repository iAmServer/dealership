import { z } from 'zod';
import { APPOINTMENT_TOOLS } from './appointments.js';
import { defineTool, ToolError } from './define-tool.js';
import { contact, hasContact, optionalName } from './contact.js';

const HISTORY_LIMIT = 10;
const phrase = z.string().trim().min(1).max(120);

/**
 * A customer's service history is personal data: only a verified customer may
 * hear it. Web chat customers are never verified, so the agent offers a service
 * advisor instead (SPEC §14, §28).
 */
export const getServiceHistory = defineTool({
  name: 'getServiceHistory',
  description:
    "Get the completed service work on the customer's vehicles, newest first. Only works for a verified customer; if it returns CUSTOMER_NOT_VERIFIED, say a service advisor can go over their history with them.",
  input: z.object({}),
  handler: async (_input, { context, services }) => {
    if (!context.customerVerified) throw new ToolError('CUSTOMER_NOT_VERIFIED');
    if (!context.customerId) throw new ToolError('CUSTOMER_REQUIRED');
    const history = await services.service.history(context);
    return { count: history.length, records: history.slice(0, HISTORY_LIMIT) };
  },
});

/** Records the problem for the service team, with the customer's contact details when they're new. */
export const createServiceRequest = defineTool({
  name: 'createServiceRequest',
  description:
    'Save a service request for the service team once the customer wants help with their vehicle: a short description in English, the category, urgency and symptoms you collected, and the vehicle. If the customer is not on file yet, include their first and last name and an email or phone number. An open request from this conversation is updated instead of duplicated.',
  input: z.object({
    ...optionalName,
    ...contact,
    description: z.string().trim().min(3).max(2000),
    category: z
      .enum([
        'BRAKES',
        'ENGINE',
        'TRANSMISSION',
        'ELECTRICAL',
        'STEERING_SUSPENSION',
        'TIRES_WHEELS',
        'HVAC',
        'EXHAUST',
        'FLUID_LEAK',
        'WARNING_LIGHT',
        'MAINTENANCE',
        'RECALL',
        'BODY_GLASS',
        'OTHER',
      ])
      .optional(),
    urgency: z.enum(['SAFETY', 'SOON', 'ROUTINE']).optional(),
    symptoms: z.array(phrase).max(10).optional(),
    vehicle: z
      .object({
        year: z.number().int().min(1950).max(2100),
        make: phrase,
        model: phrase,
        mileageKm: z.number().int().nonnegative().max(2_000_000),
      })
      .partial()
      .optional(),
  }),
  handler: async (input, { context, services, remember }) => {
    const newCustomer = !context.customerId;
    if (newCustomer && !(input.firstName && input.lastName && hasContact(input)))
      throw new ToolError('CONTACT_REQUIRED');
    const request = await services.service.createRequest(context, input);
    remember({ customerId: request.customerId, serviceRequestId: request.serviceRequestId });
    return {
      serviceRequestId: request.serviceRequestId,
      status: request.status,
      created: request.created,
    };
  },
});

export const SERVICE_TOOLS_LIST = [getServiceHistory, createServiceRequest, ...APPOINTMENT_TOOLS];
