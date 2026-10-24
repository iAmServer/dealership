import { z } from 'zod';
import { dealInput, quote } from './deals.js';
import { defineTool, ToolError } from './define-tool.js';

export const getClosingOptions = defineTool({
  name: 'getClosingOptions',
  description:
    'What the dealership offers at the close: its protection products (id, name, description, price), whether it delivers and for what fee and area, and whether it has an online credit application. Call it before offering products, delivery or a credit application. Offer only what it returns.',
  input: z.object({}),
  handler: async (_input, { context, services }) => {
    const { settings, products } = await services.closing.options(context);
    const deliveryOffered = settings.deliveryEnabled && settings.deliveryFee != null;
    return {
      products: products.map(({ id, name, description, price }) => ({
        id,
        name,
        description,
        price,
      })),
      pickup: true,
      delivery: deliveryOffered
        ? { offered: true, fee: settings.deliveryFee, area: settings.deliveryArea }
        : { offered: false },
      // The URL itself goes to the customer by email or SMS, never through the model.
      creditApplicationAvailable: Boolean(settings.creditApplicationUrl),
    };
  },
});

export const recordDeal = defineTool({
  name: 'recordDeal',
  description:
    'Record the deal the customer agreed to: vehicle, cash/finance/lease structure, term, down payment, trade, the protection products they accepted, and pickup or delivery. Call it only after you read the whole deal back from a calculatePayment result with the same inputs and the customer said yes. The numbers are recalculated here; if it returns rejected, nothing was recorded. The customer must be on file (createLead or updateLead) first. It does not finalize the sale: staff complete the paperwork.',
  input: z.object({
    ...dealInput,
    fulfilment: z
      .enum(['PICKUP', 'DELIVERY'])
      .describe('PICKUP at the dealership, or DELIVERY for the fee from getClosingOptions'),
    deliveryAddress: z
      .string()
      .trim()
      .min(5)
      .max(300)
      .optional()
      .describe('Required for DELIVERY: the address the customer gave'),
    preferredTiming: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .optional()
      .describe('When the customer would like to pick up or receive the vehicle, in their words'),
  }),
  timeoutMs: 15_000,
  handler: async (input, invocation) => {
    const { fulfilment, deliveryAddress, preferredTiming, ...structure } = input;
    if (fulfilment === 'DELIVERY' && !deliveryAddress)
      throw new ToolError('DELIVERY_ADDRESS_REQUIRED');
    const quoted = await quote({ ...structure, delivery: fulfilment === 'DELIVERY' }, invocation);
    if ('rejected' in quoted) return quoted;
    const financed = 'payment' in quoted ? quoted : undefined;
    const recorded = await invocation.services.closing.recordDeal(invocation.context, {
      stockId: quoted.stockId,
      vehicleLabel: quoted.vehicle,
      structure: input.product,
      listPrice: quoted.listPrice,
      discount: quoted.discount,
      products: quoted.protectionProducts,
      fulfilment,
      deliveryFee: quoted.deliveryFee,
      deliveryAddress: fulfilment === 'DELIVERY' ? deliveryAddress : undefined,
      tradeValue: quoted.tradeValue,
      down: quoted.down,
      termMonths: financed?.termMonths,
      frequency: financed?.frequency,
      apr: financed?.apr,
      payment: financed?.payment,
      totals: quoted,
      preferredTiming,
    });
    return { recorded: true, ...recorded, deal: quoted };
  },
});

export const requestCreditCheck = defineTool({
  name: 'requestCreditCheck',
  description:
    "Start sending the dealership's secure credit application link, by EMAIL or SMS, to the email or phone the customer gave (save it with updateLead first). It sends nothing yet: it returns a consent statement. Say the statement word for word as your whole reply, then wait. When the customer answers, call confirmCreditConsent.",
  input: z.object({ channel: z.enum(['EMAIL', 'SMS']) }),
  handler: ({ channel }, { context, services }) =>
    services.closing.requestCreditCheck(context, channel),
});

export const confirmCreditConsent = defineTool({
  name: 'confirmCreditConsent',
  description:
    "Call it right after the customer answers the consent statement from requestCreditCheck. Their reply is checked here: sent means the link went out; declined means they said no (don't ask again unless they bring it up); unclear means ask again by repeating the same statement word for word. Never say the link was sent unless it returns sent.",
  input: z.object({}),
  handler: (_input, { context, services }) => services.closing.confirmCreditConsent(context),
});

export const CLOSING_TOOLS_LIST = [
  getClosingOptions,
  recordDeal,
  requestCreditCheck,
  confirmCreditConsent,
];
