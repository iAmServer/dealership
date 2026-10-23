import {
  calculatePayment as computePayment,
  checkDealRules,
  CREDIT_TIERS,
  maxDiscountWithoutApproval,
  PAYMENT_FREQUENCIES,
} from '@dealership/config';
import type { CreditTier, DealRules, PaymentRequest } from '@dealership/types';
import { z } from 'zod';
import { defineTool, ToolError, type ToolInvocation } from './define-tool.js';
import { lowestAgentPrice } from './offers.js';

const stockId = z.string().trim().min(1).max(64).describe('The vehicle id from searchInventory');
const money = z.number().nonnegative().max(10_000_000);
const creditTier = z
  .enum(CREDIT_TIERS)
  .describe("The customer's self-reported credit. Leave out if unknown: 'fair' is assumed.");

const paymentInput = z.object({
  stockId,
  product: z.enum(['finance', 'lease']),
  termMonths: z.number().int().min(6).max(120),
  frequency: z.enum(PAYMENT_FREQUENCIES).optional().describe("Default: the dealership's default"),
  down: money.optional().describe('Cash down, default 0'),
  tradeValue: money.optional().describe('Agreed or estimated trade value, default 0'),
  apr: z.number().min(0).max(40).optional().describe("Default: the credit tier's minimum APR"),
  price: money.optional().describe('Default: the list price less any approved discount'),
  creditTier: creditTier.optional(),
});
type PaymentInput = z.infer<typeof paymentInput>;

const ASSUMED_TIER: CreditTier = 'fair';

/** One quote, checked against the dealership's rules. A rule violation is an answer, with what is allowed. */
async function quote(input: PaymentInput, { context, services }: ToolInvocation) {
  const [rules, vehicle] = await Promise.all([
    services.deals.rules(context),
    services.inventory.get(context, input.stockId),
  ]);
  if (!vehicle) throw new ToolError('VEHICLE_NOT_FOUND');
  if (vehicle.price == null) throw new ToolError('VEHICLE_HAS_NO_PRICE');
  const tier = input.creditTier ?? ASSUMED_TIER;
  const approvedDiscount = context.appliedDiscounts?.[vehicle.id] ?? 0;
  const request: PaymentRequest = {
    product: input.product,
    price: input.price ?? vehicle.price - approvedDiscount,
    down: input.down ?? 0,
    tradeValue: input.tradeValue ?? 0,
    termMonths: input.termMonths,
    apr: input.apr ?? rules.rateByCreditTier[tier].minApr,
    frequency: input.frequency ?? defaultFrequency(rules, input.product),
  };
  const violation = checkDealRules(rules, request, {
    tier,
    vehicleYear: vehicle.year,
    listPrice: vehicle.price,
    approvedDiscount,
  });
  if (violation) return { rejected: true as const, ...violation };
  return {
    stockId: vehicle.id,
    vehicle: `${vehicle.year} ${vehicle.make} ${vehicle.model}${vehicle.trim ? ` ${vehicle.trim}` : ''}`,
    creditTier: tier,
    creditTierAssumed: !input.creditTier,
    ...computePayment(rules, request, context.locale),
  };
}

const defaultFrequency = (rules: DealRules, product: PaymentRequest['product']) => {
  const allowed = rules.paymentFrequencies[product];
  return allowed.includes(rules.paymentFrequencies.default)
    ? rules.paymentFrequencies.default
    : allowed[0]!;
};

export const getDealRules = defineTool({
  name: 'getDealRules',
  description:
    "Get the dealership's deal rules: tax rate, fees, allowed payment frequencies for finance and lease, allowed terms, minimum down payment, minimum APR and maximum term per credit tier, and term limits for older vehicles. Call it before structuring any payment.",
  input: z.object({}),
  handler: async (_input, { context, services }) => {
    const rules = await services.deals.rules(context);
    // Discount limits and trade formulas stay server-side: the agent asks applyDiscount and estimateTrade.
    const {
      maxAgentDiscount: _discount,
      requireManagerApprovalAbove: _approval,
      tradeEstimate: _trade,
      ...shown
    } = rules;
    return shown;
  },
});

export const calculatePayment = defineTool({
  name: 'calculatePayment',
  description:
    'Calculate a finance or lease payment for an inventory vehicle: payment, frequency, term, APR, number of payments, taxes and fees, total cost of borrowing and all-in price. Every number you quote must come from this tool or comparePaymentOptions; never calculate yourself. If it returns rejected, the frequency, term, rate, down payment or price is not allowed: offer what it says is allowed. Every quote is an estimate on approved credit (OAC).',
  input: paymentInput,
  handler: (input, invocation) => quote(input, invocation),
});

export const comparePaymentOptions = defineTool({
  name: 'comparePaymentOptions',
  description:
    'Show the same deal several ways side by side, e.g. 72 vs 84 months, biweekly vs weekly, $2,000 vs $4,000 down, or another vehicle. Give the base quote and up to 4 variations, each changing only what differs. Rejected variations say what is allowed instead.',
  input: z.object({
    base: paymentInput,
    variations: z.array(paymentInput.partial()).min(1).max(4),
  }),
  handler: async ({ base, variations }, invocation) => ({
    base: await quote(base, invocation),
    variations: await Promise.all(
      variations.map((variation) => quote({ ...base, ...variation }, invocation)),
    ),
  }),
});

const CONDITION_FACTOR = { EXCELLENT: 1.05, GOOD: 1, FAIR: 0.9, POOR: 0.75 } as const;
/** Roughly what a kilometre more or less than a comparable is worth, as a share of its value per 10 000 km. */
const KM_FACTOR_PER_10K = 0.015;

/**
 * A ballpark trade range from the dealership's own comparable used inventory
 * (same make and model, within a year), never a promise: the appraiser decides.
 */
export const estimateTrade = defineTool({
  name: 'estimateTrade',
  description:
    "Ballpark trade-in range for the customer's vehicle, from comparable vehicles the dealership sells. Always present it as an estimate pending inspection by the appraiser. If it finds no comparables, offer an appraisal instead of guessing.",
  input: z.object({
    year: z.number().int().min(1980).max(2100),
    make: z.string().trim().min(1).max(40),
    model: z.string().trim().min(1).max(40),
    km: z.number().int().nonnegative().max(2_000_000),
    condition: z.enum(['EXCELLENT', 'GOOD', 'FAIR', 'POOR']),
  }),
  handler: async ({ year, make, model, km, condition }, { context, services }) => {
    const [rules, comparables] = await Promise.all([
      services.deals.rules(context),
      services.inventory.search(context, {
        make,
        model,
        yearMin: year - 1,
        yearMax: year + 1,
        condition: ['USED', 'CERTIFIED'],
        limit: 10,
      }),
    ]);
    const priced = comparables.filter((v) => v.price != null && v.mileage != null);
    if (!priced.length) throw new ToolError('NO_COMPARABLES');
    const values = priced.map((v) => {
      const kmAdjustment = 1 - ((km - v.mileage!) / 10_000) * KM_FACTOR_PER_10K;
      return v.price! * Math.max(0.5, Math.min(1.2, kmAdjustment));
    });
    const retail = values.reduce((sum, value) => sum + value, 0) / values.length;
    const mid = retail * rules.tradeEstimate.retailToTradeRatio * CONDITION_FACTOR[condition];
    const spread = rules.tradeEstimate.rangePercent / 100;
    const round = (value: number) => Math.round(value / 100) * 100;
    return {
      low: round(mid * (1 - spread)),
      high: round(mid * (1 + spread)),
      comparablesUsed: priced.length,
      estimate: true,
      note: 'Estimate only, pending inspection by our appraiser.',
    };
  },
});

export const applyDiscount = defineTool({
  name: 'applyDiscount',
  description:
    "Take an amount off a vehicle's price, only after frequency, term, down payment and other vehicles did not reach the customer's target. The amount is the total discount on that vehicle. Within your limit it is applied and later quotes use it; above it, the result is needs_approval: tell the customer you will get the manager to approve it, then call requestHumanHandoff with reason MANAGER_APPROVAL. below_floor means the dealership can't go that low: offer lowestPrice instead. When the customer names a price, use checkOffer instead.",
  input: z.object({
    stockId,
    amount: z.number().positive().max(1_000_000).describe('Total discount on this vehicle, in CAD'),
    reason: z.string().trim().min(3).max(300),
  }),
  handler: async ({ stockId: id, amount }, { context, services, remember }) => {
    const [rules, vehicle] = await Promise.all([
      services.deals.rules(context),
      services.inventory.get(context, id),
    ]);
    if (!vehicle) throw new ToolError('VEHICLE_NOT_FOUND');
    if (vehicle.price == null) throw new ToolError('VEHICLE_HAS_NO_PRICE');
    const floor = await services.inventory.floorPrice(context, vehicle.vin);
    const maxDiscount = maxDiscountWithoutApproval(rules, vehicle.price);
    // The unit's floor is never revealed: the agent learns only what it may offer instead.
    if (floor != null && vehicle.price - amount < floor)
      return {
        status: 'below_floor' as const,
        lowestPrice: lowestAgentPrice(vehicle.price, maxDiscount, floor),
      };
    if (amount > maxDiscount) return { status: 'needs_approval' as const, requested: amount };
    remember({ appliedDiscounts: { ...context.appliedDiscounts, [vehicle.id]: amount } });
    return {
      status: 'applied' as const,
      stockId: vehicle.id,
      discount: amount,
      listPrice: vehicle.price,
      newPrice: Math.round((vehicle.price - amount) * 100) / 100,
    };
  },
});

export const DEAL_TOOLS_LIST = [
  getDealRules,
  calculatePayment,
  comparePaymentOptions,
  estimateTrade,
  applyDiscount,
];
