/** Deal structuring rules (sales agent): the limits the assistant must stay within, per dealership. */

export type PaymentFrequency = 'weekly' | 'biweekly' | 'monthly';
export type FinanceProduct = 'finance' | 'lease';
export type CreditTier = 'excellent' | 'good' | 'fair' | 'rebuild';

/** An amount, a percentage of the vehicle price, or both (the stricter applies). */
export interface AmountOrPercent {
  amount?: number;
  percent?: number;
}

export interface DealRules {
  dealershipName: string;
  /** e.g. "NB". */
  province: string;
  /** What the assistant calls itself, e.g. "Max". */
  advisorName: string;
  /** e.g. 0.15 for 15% HST. */
  taxRate: number;
  /** Fees added to every deal (documentation, admin…), taxed like the vehicle. */
  feesIncluded: { name: string; amount: number }[];
  paymentFrequencies: {
    finance: PaymentFrequency[];
    lease: PaymentFrequency[];
    /** What to quote first when the customer's payday is unknown. */
    default: PaymentFrequency;
  };
  financeTermsMonths: number[];
  leaseTermsMonths: number[];
  /** Residual value as a fraction of the price, per lease term ("36": 0.55). Lease quotes need it. */
  leaseResidualByTerm: Record<string, number>;
  minDownPayment: AmountOrPercent;
  rateByCreditTier: Record<CreditTier, { minApr: number; maxTermMonths: number }>;
  /** The most the assistant may take off a vehicle's price on its own. */
  maxAgentDiscount: AmountOrPercent;
  /** Vehicles older than this many years get at most `olderVehicleMaxTermMonths`. */
  maxVehicleAgeForLongTerm: number;
  olderVehicleMaxTermMonths: number;
  /** A total discount above this many dollars always needs a manager. */
  requireManagerApprovalAbove: number;
  /** Trade estimates: comparable retail × this ratio, ± `rangePercent`. */
  tradeEstimate: { retailToTradeRatio: number; rangePercent: number };
}

export interface PaymentRequest {
  product: FinanceProduct;
  /** Price before taxes and fees, after any approved discount. */
  price: number;
  /**
   * Protection products and delivery (Stage 5.3): financed and taxed like the
   * price, but not part of a lease's residual. Default 0.
   */
  addOns?: number;
  down: number;
  tradeValue: number;
  termMonths: number;
  /** Annual percentage rate, e.g. 6.99. */
  apr: number;
  frequency: PaymentFrequency;
}

/** A cash deal: what the customer pays, all in (Stage 5.3). */
export interface CashQuote {
  price: number;
  addOns: number;
  fees: { name: string; amount: number }[];
  tradeValue: number;
  down: number;
  taxes: number;
  /** Price + add-ons + fees − trade + taxes. */
  totalPrice: number;
  /** What is left to pay after the deposit (down). */
  balanceDue: number;
}

export interface PaymentQuote extends PaymentRequest {
  payment: number;
  numberOfPayments: number;
  fees: { name: string; amount: number }[];
  taxes: number;
  /** Financed or capitalized amount, after down payment and trade. */
  amountFinanced: number;
  /** Lease only: what the vehicle is worth at the end, which the customer may buy it for. */
  residualValue?: number;
  /** Interest (finance) or rent charge (lease): what borrowing costs on top of the price. */
  totalCostOfBorrowing: number;
  /** Payment × number of payments. Not a price: it includes interest and taxes. */
  totalOfPayments: number;
  estimate: true;
  onApprovedCredit: true;
  disclosure: string;
}
