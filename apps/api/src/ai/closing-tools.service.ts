import { ConflictException, Injectable } from '@nestjs/common';
import {
  ToolError,
  type CreditCheckOffer,
  type CreditConsentOutcome,
  type DealDraft,
  type RecordedDeal,
} from '@dealership/ai';
import {
  classifyConsentReply,
  CREDIT_CONSENT_STATEMENT_VERSION,
  creditConsentStatement,
  creditLinkMessage,
  dealAgreedPath,
  maskDestination,
  normalizeSpeech,
} from '@dealership/config';
import type { Prisma } from '@dealership/database';
import type {
  ClosingSettings,
  CreditCheckChannel,
  Locale,
  ProtectionProduct,
  ToolContext,
} from '@dealership/types';
import { AuditService } from '../audit/audit.service.js';
import { ClosingService } from '../closing/closing.service.js';
import { DealershipsService } from '../dealerships/dealerships.service.js';
import { LeadWorkflowService } from '../leads/lead-workflow.service.js';
import { LeadDeliveryService } from '../notifications/lead-delivery.service.js';
import { NotificationsService } from '../notifications/notifications.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SalesToolsService } from './sales-tools.service.js';

/** The AI assistant acts without a user: lead history records it as `AI`. */
const AI = null;

const asLocale = (value: string): Locale => (value === 'fr-CA' ? 'fr-CA' : 'en');

/** Letters and digits only: markdown, quotes and punctuation don't change what was said. */
const comparable = (text: string) =>
  normalizeSpeech(text)
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/**
 * Closing the deal for the assistant (Stage 5.3): the agreed deal and the credit
 * application link, always scoped to `context.dealershipId`. Consent is decided
 * here from what the customer said, never from the model's account of it.
 */
@Injectable()
export class ClosingToolsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly closing: ClosingService,
    private readonly sales: SalesToolsService,
    private readonly workflow: LeadWorkflowService,
    private readonly leadDelivery: LeadDeliveryService,
    private readonly notifications: NotificationsService,
    private readonly dealerships: DealershipsService,
    private readonly audit: AuditService,
  ) {}

  async options(
    context: ToolContext,
  ): Promise<{ settings: ClosingSettings; products: ProtectionProduct[] }> {
    const [settings, products] = await Promise.all([
      this.closing.settings(context.dealershipId),
      this.closing.products(context.dealershipId, true),
    ]);
    return { settings, products };
  }

  async recordDeal(context: ToolContext, draft: DealDraft): Promise<RecordedDeal> {
    const { dealershipId } = context;
    const lead = await this.lead(context);
    const path = dealAgreedPath(lead.status);
    if (!path) throw new ToolError('LEAD_INVALID_TRANSITION');
    for (const status of path)
      await this.workflow.update(dealershipId, lead.id, { status }, AI).catch((error) => {
        if (error instanceof ConflictException) throw new ToolError('LEAD_INVALID_TRANSITION');
        throw error;
      });
    const deal = await this.prisma.$transaction(async (tx) => {
      // One agreement per lead: a new one replaces what the customer agreed before.
      await tx.deal.updateMany({
        where: { dealershipId, leadId: lead.id, status: 'AGREED' },
        data: { status: 'CANCELLED' },
      });
      return tx.deal.create({
        data: {
          dealershipId,
          leadId: lead.id,
          customerId: lead.customerId,
          conversationId: context.conversationId,
          vehicleId: draft.stockId,
          vehicleLabel: draft.vehicleLabel,
          structure: draft.structure.toUpperCase() as 'CASH' | 'FINANCE' | 'LEASE',
          listPrice: draft.listPrice,
          discount: draft.discount,
          products: draft.products as unknown as Prisma.InputJsonValue,
          fulfilment: draft.fulfilment,
          deliveryFee: draft.deliveryFee,
          deliveryAddress: draft.deliveryAddress,
          tradeValue: draft.tradeValue,
          down: draft.down,
          termMonths: draft.termMonths,
          frequency: draft.frequency,
          apr: draft.apr,
          payment: draft.payment,
          totals: draft.totals as Prisma.InputJsonValue,
          preferredTiming: draft.preferredTiming,
        },
      });
    });
    await this.workflow.addNote(dealershipId, lead.id, dealNote(draft), AI);
    await this.leadDelivery.deliver(dealershipId, lead.id, 'resend');
    return { dealId: deal.id, leadId: lead.id, leadStatus: 'DEAL_AGREED' };
  }

  async requestCreditCheck(
    context: ToolContext,
    channel: CreditCheckChannel,
  ): Promise<CreditCheckOffer> {
    const { dealershipId } = context;
    if (!context.conversationId) throw new ToolError('NO_CONVERSATION');
    const settings = await this.closing.settings(dealershipId);
    if (!settings.creditApplicationUrl) throw new ToolError('CREDIT_APPLICATION_NOT_CONFIGURED');
    const lead = await this.lead(context);
    const customer = await this.prisma.customer.findFirstOrThrow({
      where: { id: lead.customerId, dealershipId },
    });
    const address = channel === 'EMAIL' ? customer.email : customer.phone;
    if (!address) throw new ToolError('CONTACT_REQUIRED');
    await this.assertNotOptedOut(dealershipId, customer.id, channel);
    const destination = maskDestination(channel, address);
    const dealership = await this.dealerships.get(dealershipId);
    const statement = creditConsentStatement(context.locale, {
      dealership: dealership.name,
      destination,
    });
    await this.prisma.creditCheckRequest.create({
      data: {
        dealershipId,
        customerId: customer.id,
        leadId: lead.id,
        conversationId: context.conversationId,
        channel,
        destination,
        statement,
        statementVersion: CREDIT_CONSENT_STATEMENT_VERSION,
        locale: context.locale,
      },
    });
    return { statement, destination };
  }

  async confirmCreditConsent(context: ToolContext): Promise<CreditConsentOutcome> {
    const { dealershipId, conversationId } = context;
    if (!conversationId) throw new ToolError('NO_PENDING_REQUEST');
    const request = await this.prisma.creditCheckRequest.findFirst({
      where: { dealershipId, conversationId, status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
    });
    if (!request) throw new ToolError('NO_PENDING_REQUEST');
    // The customer was asked: the assistant's last reply, after the request, said the statement.
    const asked = await this.prisma.message.findFirst({
      where: { dealershipId, conversationId, role: 'ASSISTANT' },
      orderBy: { createdAt: 'desc' },
    });
    if (
      !asked ||
      asked.createdAt < request.createdAt ||
      !comparable(asked.content).includes(comparable(request.statement))
    )
      throw new ToolError('CONSENT_NOT_ASKED');
    const channel = request.channel;
    const reply = classifyConsentReply(context.customerSaid ?? '');
    if (reply === 'unclear') return { status: 'unclear', channel };
    const heard = {
      customerReply: context.customerSaid ?? '',
      aiRunId: context.aiRunId,
      consentVia: context.spoken ? ('VOICE' as const) : ('CHAT' as const),
    };
    const event = {
      actorType: 'AI' as const,
      dealershipId,
      entityType: 'CreditCheckRequest',
      entityId: request.id,
    };
    if (reply === 'no') {
      await this.prisma.creditCheckRequest.update({
        where: { id: request.id },
        data: { ...heard, status: 'DECLINED' },
      });
      await this.audit.record({
        ...event,
        action: 'creditCheck.declined',
        changes: { channel, customerReply: heard.customerReply },
      });
      return { status: 'declined', channel };
    }
    await this.assertNotOptedOut(dealershipId, request.customerId, channel);
    const [settings, dealership] = await Promise.all([
      this.closing.settings(dealershipId),
      this.dealerships.get(dealershipId),
    ]);
    if (!settings.creditApplicationUrl) throw new ToolError('CREDIT_APPLICATION_NOT_CONFIGURED');
    const consentedAt = new Date();
    await this.prisma.creditCheckRequest.update({
      where: { id: request.id },
      data: { ...heard, status: 'CONSENTED', consentedAt },
    });
    await this.audit.record({
      ...event,
      action: 'creditCheck.consented',
      changes: {
        channel,
        destination: request.destination,
        statementVersion: request.statementVersion,
        statement: request.statement,
        customerReply: heard.customerReply,
        consentVia: heard.consentVia,
      },
    });
    const message = creditLinkMessage(asLocale(request.locale), {
      dealership: dealership.name,
      url: settings.creditApplicationUrl,
    });
    const notificationId = await this.notifications.enqueue(dealershipId, {
      customerId: request.customerId,
      channel,
      ...(channel === 'EMAIL' && { subject: message.subject }),
      body: message.body,
      purpose: 'credit-check.link',
      idempotencyKey: `credit-check:${request.id}`,
      requested: true,
    });
    await this.prisma.creditCheckRequest.update({
      where: { id: request.id },
      data: { notificationId },
    });
    return { status: 'sent', channel };
  }

  /** The conversation's open lead; a won or lost one can't take a deal. */
  private async lead(context: ToolContext) {
    const { dealershipId } = context;
    const openId = await this.sales.openLeadId(context);
    const id = openId ?? context.leadId;
    const lead = id ? await this.prisma.lead.findFirst({ where: { id, dealershipId } }) : null;
    if (!lead) throw new ToolError('NO_LEAD');
    if (!openId) throw new ToolError('LEAD_INVALID_TRANSITION');
    return lead;
  }

  private async assertNotOptedOut(
    dealershipId: string,
    customerId: string,
    channel: CreditCheckChannel,
  ): Promise<void> {
    const consent = await this.prisma.customerConsent.findUnique({
      where: { dealershipId_customerId_channel: { dealershipId, customerId, channel } },
    });
    if (consent?.status === 'REVOKED') throw new ToolError('CHANNEL_OPTED_OUT');
  }
}

/** What staff read in the lead's history, in a form that reads the same in either language. */
export function dealNote(deal: DealDraft): string {
  const money = (value: number) => `$${value.toFixed(2)}`;
  const structure =
    deal.structure === 'cash'
      ? 'cash'
      : `${deal.structure} ${deal.termMonths} mo ${deal.frequency} ${money(deal.payment ?? 0)}`;
  return [
    `Deal agreed: ${deal.vehicleLabel}`,
    structure,
    deal.discount > 0 && `discount ${money(deal.discount)}`,
    deal.products.length &&
      `products: ${deal.products.map((p) => `${p.name} (${money(p.price)})`).join(', ')}`,
    deal.tradeValue > 0 && `trade ${money(deal.tradeValue)}`,
    deal.down > 0 && `down ${money(deal.down)}`,
    deal.fulfilment === 'DELIVERY'
      ? `delivery to ${deal.deliveryAddress} (${money(deal.deliveryFee)})`
      : 'pickup',
    deal.preferredTiming && `timing: ${deal.preferredTiming}`,
  ]
    .filter(Boolean)
    .join(' · ');
}
