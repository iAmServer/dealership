import type {
  AmountOrPercent,
  CashQuote,
  Locale,
  CreditTier,
  DealRules,
  FinanceProduct,
  PaymentFrequency,
  PaymentQuote,
  PaymentRequest,
} from '@dealership/types';
import { differenceInCalendarYears } from 'date-fns';
import { z } from 'zod';

export const PAYMENT_FREQUENCIES = ['weekly', 'biweekly', 'monthly'] as const;
export const CREDIT_TIERS = ['excellent', 'good', 'fair', 'rebuild'] as const;

/**
 * Platform defaults for a dealership without its own rules (DealRules table).
 * Starting values for the demo: each dealership must review its taxes, fees,
 * rates and limits before going live.
 */
export const DEFAULT_DEAL_RULES: Omit<DealRules, 'dealershipName' | 'province'> = {
  advisorName: 'Max',
  taxRate: 0.15,
  feesIncluded: [{ name: 'Documentation fee', amount: 499 }],
  paymentFrequencies: {
    finance: ['weekly', 'biweekly', 'monthly'],
    lease: ['biweekly', 'monthly'],
    default: 'biweekly',
  },
  financeTermsMonths: [36, 48, 60, 72, 84, 96],
  leaseTermsMonths: [24, 36, 48],
  leaseResidualByTerm: { '24': 0.65, '36': 0.55, '48': 0.45 },
  minDownPayment: { amount: 0 },
  rateByCreditTier: {
    excellent: { minApr: 4.99, maxTermMonths: 96 },
    good: { minApr: 6.99, maxTermMonths: 96 },
    fair: { minApr: 9.99, maxTermMonths: 84 },
    rebuild: { minApr: 14.99, maxTermMonths: 72 },
  },
  maxAgentDiscount: { amount: 500, percent: 2 },
  maxVehicleAgeForLongTerm: 6,
  olderVehicleMaxTermMonths: 60,
  requireManagerApprovalAbove: 1000,
  tradeEstimate: { retailToTradeRatio: 0.8, rangePercent: 10 },
};

const frequency = z.enum(PAYMENT_FREQUENCIES);
const months = z.number().int().min(6).max(120);
const money = z.number().nonnegative().max(1_000_000);
const tierLimits = z.object({ minApr: z.number().min(0).max(40), maxTermMonths: months });
const amountOrPercent = z
  .object({ amount: money.optional(), percent: z.number().min(0).max(100).optional() })
  .strict();

/** A dealership's stored rules: any subset of the defaults, validated before use. */
export const dealRulesOverrideSchema = z
  .object({
    advisorName: z.string().trim().min(1).max(40),
    taxRate: z.number().min(0).max(0.3),
    feesIncluded: z.array(z.object({ name: z.string().trim().min(1).max(60), amount: money })),
    paymentFrequencies: z.object({
      finance: z.array(frequency).min(1),
      lease: z.array(frequency).min(1),
      default: frequency,
    }),
    financeTermsMonths: z.array(months).min(1),
    leaseTermsMonths: z.array(months).min(1),
    leaseResidualByTerm: z.record(z.string(), z.number().min(0).max(1)),
    minDownPayment: amountOrPercent,
    rateByCreditTier: z.object({
      excellent: tierLimits,
      good: tierLimits,
      fair: tierLimits,
      rebuild: tierLimits,
    }),
    maxAgentDiscount: amountOrPercent,
    maxVehicleAgeForLongTerm: z.number().int().min(0).max(50),
    olderVehicleMaxTermMonths: months,
    requireManagerApprovalAbove: money,
    tradeEstimate: z.object({
      retailToTradeRatio: z.number().min(0.3).max(1),
      rangePercent: z.number().min(0).max(50),
    }),
  })
  .partial();

/** Stored rules over the defaults; anything invalid falls back to the defaults. */
export function resolveDealRules(
  dealership: { name: string; province?: string | null },
  stored: unknown,
): DealRules {
  const parsed = dealRulesOverrideSchema.safeParse(stored ?? {});
  return {
    ...DEFAULT_DEAL_RULES,
    ...(parsed.success ? parsed.data : {}),
    dealershipName: dealership.name,
    province: dealership.province ?? '',
  };
}

const PERIODS_PER_YEAR: Record<PaymentFrequency, number> = {
  weekly: 52,
  biweekly: 26,
  monthly: 12,
};
const cents = (value: number) => Math.round(value * 100) / 100;

/** The stricter of an amount and a percentage of `base`; undefined when neither is set. */
export function amountLimit(limit: AmountOrPercent, base: number): number | undefined {
  const options = [
    limit.amount,
    limit.percent === undefined ? undefined : (limit.percent / 100) * base,
  ].filter((value): value is number => value !== undefined);
  return options.length ? cents(Math.min(...options)) : undefined;
}

/** Of a minimum, the higher of an amount and a percentage of `base`. */
export function minimumAmount(limit: AmountOrPercent, base: number): number {
  return cents(Math.max(limit.amount ?? 0, ((limit.percent ?? 0) / 100) * base));
}

/** The largest total discount the assistant may give on a vehicle without a manager. */
export const maxDiscountWithoutApproval = (rules: DealRules, price: number): number =>
  Math.min(amountLimit(rules.maxAgentDiscount, price) ?? 0, rules.requireManagerApprovalAbove);

/** Terms the dealership offers for this product, credit tier and vehicle age. */
export function allowedTerms(
  rules: DealRules,
  product: FinanceProduct,
  tier: CreditTier,
  vehicleYear: number | undefined,
  now = new Date(),
): number[] {
  const terms = product === 'finance' ? rules.financeTermsMonths : rules.leaseTermsMonths;
  const age =
    vehicleYear === undefined ? 0 : differenceInCalendarYears(now, new Date(vehicleYear, 0, 1));
  const cap = Math.min(
    rules.rateByCreditTier[tier].maxTermMonths,
    age > rules.maxVehicleAgeForLongTerm ? rules.olderVehicleMaxTermMonths : Infinity,
  );
  return terms
    .filter((term) => term <= cap)
    .filter(
      (term) => product === 'finance' || rules.leaseResidualByTerm[String(term)] !== undefined,
    );
}

export type DealRuleViolation =
  | { code: 'FREQUENCY_NOT_ALLOWED'; allowed: PaymentFrequency[] }
  | { code: 'TERM_NOT_ALLOWED'; allowed: number[] }
  | { code: 'RATE_BELOW_TIER_MINIMUM'; minApr: number }
  | { code: 'DOWN_PAYMENT_TOO_LOW'; minimum: number }
  | { code: 'PRICE_BELOW_ALLOWED'; minimum: number };

/**
 * Whether a quote stays within the dealership's rules. Enforced here, server-side:
 * the prompt describing the rules is not what keeps the assistant inside them.
 */
export function checkDealRules(
  rules: DealRules,
  request: PaymentRequest,
  deal: { tier: CreditTier; vehicleYear?: number; listPrice: number; approvedDiscount: number },
  now = new Date(),
): DealRuleViolation | undefined {
  const frequencies = rules.paymentFrequencies[request.product];
  if (!frequencies.includes(request.frequency))
    return { code: 'FREQUENCY_NOT_ALLOWED', allowed: frequencies };
  const terms = allowedTerms(rules, request.product, deal.tier, deal.vehicleYear, now);
  if (!terms.includes(request.termMonths)) return { code: 'TERM_NOT_ALLOWED', allowed: terms };
  const { minApr } = rules.rateByCreditTier[deal.tier];
  if (request.apr < minApr) return { code: 'RATE_BELOW_TIER_MINIMUM', minApr };
  return checkPriceAndDown(rules, request, deal);
}

/** The rules every deal follows, cash included: the minimum down payment and the price floor. */
export function checkPriceAndDown(
  rules: DealRules,
  request: { price: number; down: number },
  deal: { listPrice: number; approvedDiscount: number },
): DealRuleViolation | undefined {
  const minimum = minimumAmount(rules.minDownPayment, deal.listPrice);
  if (request.down < minimum) return { code: 'DOWN_PAYMENT_TOO_LOW', minimum };
  const floor = cents(deal.listPrice - deal.approvedDiscount);
  if (request.price < floor) return { code: 'PRICE_BELOW_ALLOWED', minimum: floor };
  return undefined;
}

/** Level payment that amortizes `principal` down to `balloon` over `n` periods at rate `r`. */
function periodicPayment(principal: number, balloon: number, r: number, n: number): number {
  if (r === 0) return (principal - balloon) / n;
  return ((principal - balloon / (1 + r) ** n) * r) / (1 - (1 + r) ** -n);
}

const FREQUENCY_LABEL: Record<Locale, Record<PaymentFrequency, string>> = {
  en: { weekly: 'weekly', biweekly: 'biweekly', monthly: 'monthly' },
  'fr-CA': { weekly: 'hebdomadaires', biweekly: 'aux deux semaines', monthly: 'mensuels' },
};

/** The quote's disclosure in the customer's language (French amounts as "9,99 %"). */
function quoteDisclosure(request: PaymentRequest, payments: number, locale: Locale): string {
  const frequency = FREQUENCY_LABEL[locale][request.frequency];
  if (locale === 'fr-CA')
    return `Estimation sous réserve d’approbation de crédit : taux de ${String(request.apr).replace('.', ',')} %, ${request.termMonths} mois, ${payments} versements ${frequency}.`;
  return `Estimate, on approved credit (OAC): ${request.apr}% APR, ${request.termMonths} months, ${payments} ${frequency} payments.`;
}

/**
 * A finance or lease payment, amortized per period at the frequency's own
 * periodic rate (APR ÷ payments per year), not a monthly payment divided down.
 * Finance: taxes on price + fees − trade are financed. Lease: taxes apply to each
 * payment. Always an estimate, on approved credit.
 */
export function calculatePayment(
  rules: DealRules,
  request: PaymentRequest,
  locale: Locale = 'en',
): PaymentQuote {
  const perYear = PERIODS_PER_YEAR[request.frequency];
  const n = Math.round((request.termMonths / 12) * perYear);
  const r = request.apr / 100 / perYear;
  const fees = rules.feesIncluded;
  const feeTotal = fees.reduce((sum, fee) => sum + fee.amount, 0);
  const disclosure = quoteDisclosure(request, n, locale);
  const base = {
    ...request,
    numberOfPayments: n,
    fees,
    estimate: true as const,
    onApprovedCredit: true as const,
    disclosure,
  };

  const addOns = request.addOns ?? 0;
  if (request.product === 'finance') {
    const taxable = Math.max(0, request.price + addOns + feeTotal - request.tradeValue);
    const taxes = taxable * rules.taxRate;
    const amountFinanced = Math.max(0, taxable + taxes - request.down);
    const payment = periodicPayment(amountFinanced, 0, r, n);
    return {
      ...base,
      payment: cents(payment),
      taxes: cents(taxes),
      amountFinanced: cents(amountFinanced),
      totalCostOfBorrowing: cents(payment * n - amountFinanced),
      totalOfPayments: cents(cents(payment) * n),
    };
  }

  const residualValue =
    request.price * (rules.leaseResidualByTerm[String(request.termMonths)] ?? 0);
  const capitalized = Math.max(
    0,
    request.price + addOns + feeTotal - request.tradeValue - request.down,
  );
  const beforeTax = periodicPayment(capitalized, residualValue, r, n);
  const taxes = beforeTax * rules.taxRate * n;
  const payment = beforeTax * (1 + rules.taxRate);
  return {
    ...base,
    payment: cents(payment),
    taxes: cents(taxes),
    amountFinanced: cents(capitalized),
    residualValue: cents(residualValue),
    totalCostOfBorrowing: cents(beforeTax * n - (capitalized - residualValue)),
    totalOfPayments: cents(cents(payment) * n),
  };
}

/** A cash deal's all-in price: taxes apply to price, add-ons and fees less the trade. */
export function calculateCashTotal(
  rules: DealRules,
  request: { price: number; addOns?: number; down: number; tradeValue: number },
): CashQuote {
  const addOns = request.addOns ?? 0;
  const fees = rules.feesIncluded;
  const feeTotal = fees.reduce((sum, fee) => sum + fee.amount, 0);
  const taxable = Math.max(0, request.price + addOns + feeTotal - request.tradeValue);
  const taxes = taxable * rules.taxRate;
  const totalPrice = taxable + taxes;
  return {
    price: request.price,
    addOns: cents(addOns),
    fees,
    tradeValue: request.tradeValue,
    down: request.down,
    taxes: cents(taxes),
    totalPrice: cents(totalPrice),
    balanceDue: cents(Math.max(0, totalPrice - request.down)),
  };
}
