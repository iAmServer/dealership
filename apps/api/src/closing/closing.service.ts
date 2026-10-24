import { Injectable } from '@nestjs/common';
import type {
  AgreedDeal,
  ClosingSettings,
  CreditCheckRecord,
  LeadClosing,
  ProtectionProduct,
} from '@dealership/types';
import type { Prisma } from '@dealership/database';
import { notFound } from '../common/not-found.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  ProtectionProductInput,
  UpdateClosingSettingsInput,
  UpdateProtectionProductInput,
} from './closing.schemas.js';

const DEFAULT_SETTINGS: ClosingSettings = {
  creditApplicationUrl: null,
  deliveryEnabled: false,
  deliveryFee: null,
  deliveryArea: null,
};

const money = (value: Prisma.Decimal | null): number | null =>
  value === null ? null : Number(value);

/**
 * Settings → Closing (Stage 5.3): the credit application link, delivery, and the
 * protection products the assistant may offer. Always scoped to one dealership.
 */
@Injectable()
export class ClosingService {
  constructor(private readonly prisma: PrismaService) {}

  async settings(dealershipId: string): Promise<ClosingSettings> {
    const row = await this.prisma.closingSettings.findUnique({ where: { dealershipId } });
    if (!row) return DEFAULT_SETTINGS;
    return {
      creditApplicationUrl: row.creditApplicationUrl,
      deliveryEnabled: row.deliveryEnabled,
      deliveryFee: money(row.deliveryFee),
      deliveryArea: row.deliveryArea,
    };
  }

  async updateSettings(
    dealershipId: string,
    input: UpdateClosingSettingsInput,
    userId?: string,
  ): Promise<ClosingSettings> {
    await this.prisma.closingSettings.upsert({
      where: { dealershipId },
      create: { dealershipId, ...input, updatedById: userId },
      update: { ...input, updatedById: userId },
    });
    return this.settings(dealershipId);
  }

  /** All products for staff; `activeOnly` for the assistant. In display order. */
  async products(dealershipId: string, activeOnly = false): Promise<ProtectionProduct[]> {
    const rows = await this.prisma.protectionProduct.findMany({
      where: { dealershipId, ...(activeOnly && { active: true }) },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    return rows.map(toProduct);
  }

  async createProduct(
    dealershipId: string,
    input: ProtectionProductInput,
  ): Promise<ProtectionProduct> {
    return toProduct(
      await this.prisma.protectionProduct.create({ data: { dealershipId, ...input } }),
    );
  }

  async updateProduct(
    dealershipId: string,
    id: string,
    input: UpdateProtectionProductInput,
  ): Promise<ProtectionProduct> {
    await this.ownProduct(dealershipId, id);
    return toProduct(await this.prisma.protectionProduct.update({ where: { id }, data: input }));
  }

  /** Agreed deals keep their own copy of the product, so deleting it changes no deal. */
  async deleteProduct(dealershipId: string, id: string): Promise<void> {
    await this.ownProduct(dealershipId, id);
    await this.prisma.protectionProduct.delete({ where: { id } });
  }

  /** The lead's agreed deal and credit application requests, for staff. */
  async leadClosing(dealershipId: string, leadId: string): Promise<LeadClosing> {
    const lead = await this.prisma.lead.findFirst({
      where: { id: leadId, dealershipId },
      select: { id: true },
    });
    if (!lead) throw notFound('Lead');
    const [deal, creditChecks] = await Promise.all([
      this.prisma.deal.findFirst({
        where: { dealershipId, leadId, status: 'AGREED' },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.creditCheckRequest.findMany({
        where: { dealershipId, leadId },
        orderBy: { createdAt: 'desc' },
      }),
    ]);
    return {
      deal: deal && toDeal(deal),
      creditChecks: creditChecks.map(toCreditCheck),
    };
  }

  private async ownProduct(dealershipId: string, id: string): Promise<void> {
    const found = await this.prisma.protectionProduct.count({ where: { id, dealershipId } });
    if (!found) throw notFound('ProtectionProduct');
  }
}

type ProductRow = Prisma.ProtectionProductGetPayload<object>;
type DealRow = Prisma.DealGetPayload<object>;
type CreditCheckRow = Prisma.CreditCheckRequestGetPayload<object>;

function toProduct(row: ProductRow): ProtectionProduct {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    price: Number(row.price),
    active: row.active,
    sortOrder: row.sortOrder,
  };
}

function toDeal(row: DealRow): AgreedDeal {
  return {
    id: row.id,
    leadId: row.leadId,
    vehicleId: row.vehicleId,
    vehicleLabel: row.vehicleLabel,
    structure: row.structure.toLowerCase() as AgreedDeal['structure'],
    listPrice: Number(row.listPrice),
    discount: Number(row.discount),
    products: row.products as unknown as AgreedDeal['products'],
    fulfilment: row.fulfilment,
    deliveryFee: Number(row.deliveryFee),
    deliveryAddress: row.deliveryAddress,
    tradeValue: Number(row.tradeValue),
    down: Number(row.down),
    termMonths: row.termMonths,
    frequency: row.frequency,
    apr: money(row.apr),
    payment: money(row.payment),
    totals: row.totals as Record<string, unknown>,
    preferredTiming: row.preferredTiming,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
  };
}

function toCreditCheck(row: CreditCheckRow): CreditCheckRecord {
  return {
    id: row.id,
    channel: row.channel,
    destination: row.destination,
    statement: row.statement,
    status: row.status,
    customerReply: row.customerReply,
    consentVia: row.consentVia,
    consentedAt: row.consentedAt?.toISOString() ?? null,
    sent: row.notificationId !== null,
    createdAt: row.createdAt.toISOString(),
  };
}
