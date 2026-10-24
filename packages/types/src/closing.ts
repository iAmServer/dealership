/** Closing the deal (Stage 5.3): what a dealership offers at the close, and what was agreed. */

export type DealStructure = 'cash' | 'finance' | 'lease';
export type Fulfilment = 'PICKUP' | 'DELIVERY';
export type CreditCheckChannel = 'EMAIL' | 'SMS';
export type CreditCheckStatus = 'PENDING' | 'CONSENTED' | 'DECLINED';
export type ConsentVia = 'CHAT' | 'VOICE';

export interface ClosingSettings {
  /** The dealership's own credit application (https). The assistant never sees it. */
  creditApplicationUrl: string | null;
  deliveryEnabled: boolean;
  deliveryFee: number | null;
  /** Shown to the customer, e.g. "Within 100 km of Moncton". */
  deliveryArea: string | null;
}

export type UpdateClosingSettingsRequest = Partial<ClosingSettings>;

/** A dealer-configured add-on, e.g. paint protection. */
export interface ProtectionProduct {
  id: string;
  name: string;
  description: string | null;
  price: number;
  active: boolean;
  sortOrder: number;
}

export interface ProtectionProductRequest {
  name: string;
  description?: string | null;
  price: number;
  active?: boolean;
  sortOrder?: number;
}

/** A product as agreed: name and price are kept even if the product changes later. */
export interface AgreedProduct {
  productId: string;
  name: string;
  price: number;
}

/** The deal the customer agreed with the assistant, as a snapshot. */
export interface AgreedDeal {
  id: string;
  leadId: string;
  vehicleId: string;
  vehicleLabel: string;
  structure: DealStructure;
  listPrice: number;
  discount: number;
  products: AgreedProduct[];
  fulfilment: Fulfilment;
  deliveryFee: number;
  deliveryAddress: string | null;
  tradeValue: number;
  down: number;
  termMonths: number | null;
  frequency: string | null;
  apr: number | null;
  payment: number | null;
  /** The server's quote at the time, as the tool returned it. */
  totals: Record<string, unknown>;
  preferredTiming: string | null;
  status: 'AGREED' | 'CANCELLED';
  createdAt: string;
}

/** A credit application link request and the customer's recorded answer. */
export interface CreditCheckRecord {
  id: string;
  channel: CreditCheckChannel;
  /** Masked, e.g. "j•••@gmail.com". */
  destination: string;
  statement: string;
  status: CreditCheckStatus;
  customerReply: string | null;
  consentVia: ConsentVia | null;
  consentedAt: string | null;
  sent: boolean;
  createdAt: string;
}

export interface LeadClosing {
  deal: AgreedDeal | null;
  creditChecks: CreditCheckRecord[];
}
