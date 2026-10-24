import type { DealRules, PaymentRequest } from '@dealership/types';
import { describe, expect, it } from 'vitest';
import {
  allowedTerms,
  calculateCashTotal,
  calculatePayment,
  checkDealRules,
  maxDiscountWithoutApproval,
  resolveDealRules,
} from './deal-rules.js';

const rules: DealRules = {
  ...resolveDealRules({ name: 'Rallye', province: 'NB' }, null),
  taxRate: 0,
  feesIncluded: [],
};
const request: PaymentRequest = {
  product: 'finance',
  price: 30_000,
  down: 0,
  tradeValue: 0,
  termMonths: 60,
  apr: 6,
  frequency: 'monthly',
};
const now = new Date(2026, 9, 12);
const deal = { tier: 'good' as const, vehicleYear: 2025, listPrice: 30_000, approvedDiscount: 0 };

describe('calculatePayment', () => {
  it('amortizes a monthly finance payment', () => {
    const quote = calculatePayment(rules, request);
    expect(quote.payment).toBe(579.98);
    expect(quote.numberOfPayments).toBe(60);
    expect(quote.totalCostOfBorrowing).toBeCloseTo(4798.8, 0);
    expect(quote).toMatchObject({ estimate: true, onApprovedCredit: true });
    expect(quote.disclosure).toMatch(/OAC/);
    // The sum of all payments is never called a price; the interest is shown on its own.
    expect(quote.totalOfPayments).toBe(34_798.8);
    expect(quote).not.toHaveProperty('allInPrice');
  });

  it("writes the disclosure in the customer's language", () => {
    expect(
      calculatePayment(rules, { ...request, apr: 9.99, frequency: 'biweekly' }, 'fr-CA').disclosure,
    ).toBe(
      'Estimation sous réserve d’approbation de crédit : taux de 9,99 %, 60 mois, 130 versements aux deux semaines.',
    );
  });

  it('amortizes weekly and biweekly at their own periodic rate, not the monthly payment divided', () => {
    const weekly = calculatePayment(rules, { ...request, frequency: 'weekly' });
    const biweekly = calculatePayment(rules, { ...request, frequency: 'biweekly' });
    expect(weekly.numberOfPayments).toBe(260);
    expect(biweekly.numberOfPayments).toBe(130);
    // Not 579.98 × 12 ÷ 52 = 133.84: paying more often costs a little less interest.
    expect(weekly.payment).toBeLessThan(133.84);
    expect(weekly.totalCostOfBorrowing).toBeLessThan(biweekly.totalCostOfBorrowing);
    expect(biweekly.totalCostOfBorrowing).toBeLessThan(4798.8);
  });

  it('finances taxes and fees on the price less the trade, then takes off the down payment', () => {
    const taxed = { ...rules, taxRate: 0.15, feesIncluded: [{ name: 'Doc', amount: 500 }] };
    const quote = calculatePayment(taxed, { ...request, tradeValue: 5_000, down: 2_000 });
    expect(quote.taxes).toBe(3_825); // (30 000 + 500 − 5 000) × 15 %
    expect(quote.amountFinanced).toBe(27_325);
  });

  it('pays a lease down to the residual and taxes each payment', () => {
    const lease = calculatePayment(
      { ...rules, taxRate: 0.15 },
      { ...request, product: 'lease', termMonths: 36, apr: 0 },
    );
    expect(lease.residualValue).toBe(16_500); // 55 % of 30 000
    expect(lease.payment).toBe(cents(((30_000 - 16_500) / 36) * 1.15));
  });

  it('finances and taxes add-ons (products, delivery) without raising the lease residual', () => {
    const taxed = { ...rules, taxRate: 0.15, feesIncluded: [] };
    const quote = calculatePayment(taxed, { ...request, addOns: 1_000 });
    expect(quote.taxes).toBe(4_650); // (30 000 + 1 000) × 15 %
    expect(quote.amountFinanced).toBe(35_650);
    const lease = calculatePayment(rules, {
      ...request,
      product: 'lease',
      termMonths: 36,
      apr: 0,
      addOns: 900,
    });
    expect(lease.residualValue).toBe(16_500);
    expect(lease.payment).toBe(cents((30_900 - 16_500) / 36));
  });
});

describe('calculateCashTotal', () => {
  it('taxes price, add-ons and fees less the trade, then takes off the deposit', () => {
    const taxed = { ...rules, taxRate: 0.15, feesIncluded: [{ name: 'Doc', amount: 500 }] };
    const cash = calculateCashTotal(taxed, {
      price: 20_000,
      addOns: 1_000,
      tradeValue: 5_000,
      down: 1_000,
    });
    expect(cash.taxes).toBe(2_475); // (20 000 + 1 000 + 500 − 5 000) × 15 %
    expect(cash.totalPrice).toBe(18_975);
    expect(cash.balanceDue).toBe(17_975);
  });
});

const cents = (value: number) => Math.round(value * 100) / 100;

describe('checkDealRules', () => {
  it('refuses a frequency the product does not allow (no weekly leases by default)', () => {
    expect(
      checkDealRules(
        rules,
        { ...request, product: 'lease', termMonths: 36, frequency: 'weekly' },
        deal,
        now,
      ),
    ).toEqual({ code: 'FREQUENCY_NOT_ALLOWED', allowed: ['biweekly', 'monthly'] });
  });

  it("caps the term at the credit tier's maximum", () => {
    const violation = checkDealRules(
      rules,
      { ...request, termMonths: 96, apr: 14.99 },
      { ...deal, tier: 'rebuild' },
      now,
    );
    expect(violation).toEqual({ code: 'TERM_NOT_ALLOWED', allowed: [36, 48, 60, 72] });
  });

  it('caps the term for older vehicles', () => {
    expect(allowedTerms(rules, 'finance', 'excellent', 2015, now)).toEqual([36, 48, 60]);
    expect(allowedTerms(rules, 'finance', 'excellent', 2024, now)).toContain(96);
  });

  it("refuses a rate below the tier's minimum, and a price below list less approved discounts", () => {
    expect(checkDealRules(rules, { ...request, apr: 3.99 }, deal, now)).toEqual({
      code: 'RATE_BELOW_TIER_MINIMUM',
      minApr: 6.99,
    });
    expect(
      checkDealRules(
        rules,
        { ...request, apr: 6.99, price: 29_000 },
        { ...deal, approvedDiscount: 500 },
        now,
      ),
    ).toEqual({ code: 'PRICE_BELOW_ALLOWED', minimum: 29_500 });
    expect(
      checkDealRules(
        rules,
        { ...request, apr: 6.99, price: 29_500 },
        { ...deal, approvedDiscount: 500 },
        now,
      ),
    ).toBeUndefined();
  });

  it('applies the minimum down payment', () => {
    const strict = { ...rules, minDownPayment: { amount: 1_000, percent: 10 } };
    expect(checkDealRules(strict, { ...request, apr: 7 }, deal, now)).toEqual({
      code: 'DOWN_PAYMENT_TOO_LOW',
      minimum: 3_000,
    });
  });
});

describe('deal rule limits', () => {
  it('lets the assistant discount the stricter of its amount and percentage, never above the manager threshold', () => {
    expect(maxDiscountWithoutApproval(rules, 30_000)).toBe(500); // min(500, 2 % = 600, 1 000)
    expect(maxDiscountWithoutApproval(rules, 20_000)).toBe(400);
    expect(
      maxDiscountWithoutApproval({ ...rules, maxAgentDiscount: { amount: 5_000 } }, 30_000),
    ).toBe(1_000);
  });

  it('ignores invalid stored rules', () => {
    expect(resolveDealRules({ name: 'X' }, { taxRate: 'lots' }).taxRate).toBe(0.15);
    expect(resolveDealRules({ name: 'X' }, { taxRate: 0.13 }).taxRate).toBe(0.13);
  });
});
