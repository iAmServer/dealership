import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  ToolError,
  type CapturedLead,
  type CustomerContact,
  type LeadCapture,
  type LeadChange,
} from '@dealership/ai';
import { appointmentSetPath } from '@dealership/config';
import type { LeadStatus, ToolContext } from '@dealership/types';
import { CustomersService } from '../customers/customers.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { LeadWorkflowService } from '../leads/lead-workflow.service.js';
import { grantImpliedConsent } from '@dealership/database';
import { FollowUpsService } from '../follow-ups/follow-ups.service.js';
import { LeadDeliveryService } from '../notifications/lead-delivery.service.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** The AI assistant acts without a user: lead history records it as `AI`. */
const AI = null;
const OPEN_STATUSES: LeadStatus[] = [
  'NEW',
  'CONTACTED',
  'QUALIFIED',
  'APPOINTMENT_SET',
  'DEAL_AGREED',
];

/**
 * The assistant's customer and lead actions (Stage 5.2), always scoped
 * to `context.dealershipId`. Business outcomes the agent should explain become
 * `ToolError` codes; everything else stays an error.
 */
@Injectable()
export class SalesToolsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly customers: CustomersService,
    private readonly workflow: LeadWorkflowService,
    private readonly inventory: InventoryService,
    private readonly followUps: FollowUpsService,
    private readonly leadDelivery: LeadDeliveryService,
  ) {}

  /** The conversation's customer, else the one with this contact, else a new customer. */
  async resolveCustomer(
    context: ToolContext,
    person: CustomerContact & { firstName?: string; lastName?: string },
  ): Promise<string> {
    const { dealershipId } = context;
    const known =
      (await this.ownCustomer(dealershipId, context.customerId)) ??
      (await this.identify(context, person))?.customerId;
    if (known) return known;
    if (!person.firstName || !person.lastName || !(person.email || person.phone))
      throw new ToolError('CONTACT_REQUIRED');
    return this.createCustomer(context, {
      ...person,
      firstName: person.firstName,
      lastName: person.lastName,
    });
  }

  async identify(context: ToolContext, contact: CustomerContact) {
    try {
      const customer = await this.customers.lookup(context.dealershipId, contact);
      return { customerId: customer.id };
    } catch (error) {
      if (error instanceof NotFoundException) return null;
      throw error;
    }
  }

  async capture(context: ToolContext, input: LeadCapture): Promise<CapturedLead> {
    const { dealershipId } = context;
    if (input.vehicleId) await this.assertVehicle(dealershipId, input.vehicleId);
    const customerId = await this.resolveCustomer(context, input);
    await this.recordInquiryConsent(dealershipId, customerId, input);
    const open = await this.openLead(dealershipId, { customerId });
    const captured = open
      ? {
          ...(await this.change(context, open, { vehicleId: input.vehicleId, note: input.notes })),
          created: false,
        }
      : await this.workflow
          .create(
            dealershipId,
            { customerId, source: 'WEB_CHAT', vehicleId: input.vehicleId, notes: input.notes },
            AI,
          )
          .then((lead) => ({ leadId: lead.id, customerId, status: lead.status, created: true }));
    await this.leadDelivery.deliver(
      dealershipId,
      captured.leadId,
      captured.created ? 'new' : 'resend',
    );
    if (input.wantsQuote)
      await this.followUps.trigger(dealershipId, {
        trigger: 'QUOTE_REQUESTED',
        subjectId: captured.leadId,
        customerId,
      });
    return captured;
  }

  /** Asking to be contacted is an inquiry: implied consent on the channels given (CASL, Stage 9.2). */
  private async recordInquiryConsent(
    dealershipId: string,
    customerId: string,
    contact: { phone?: string; email?: string },
  ): Promise<void> {
    if (contact.phone)
      await grantImpliedConsent(this.prisma, dealershipId, customerId, 'SMS', 'WEB_CHAT');
    if (contact.email)
      await grantImpliedConsent(this.prisma, dealershipId, customerId, 'EMAIL', 'WEB_CHAT');
  }

  /** Changes the conversation's open lead, or returns null when there is none. */
  async update(context: ToolContext, input: LeadChange): Promise<CapturedLead | null> {
    if (input.vehicleId) await this.assertVehicle(context.dealershipId, input.vehicleId);
    const lead = await this.openLead(context.dealershipId, context);
    if (!lead) return null;
    const changed = await this.change(context, lead, input);
    await this.leadDelivery.deliver(context.dealershipId, lead.id, 'resend');
    return { ...changed, created: false };
  }

  private async change(
    context: ToolContext,
    lead: { id: string; customerId: string; status: LeadStatus; vehicleId: string | null },
    { status, vehicleId, note }: LeadChange,
  ): Promise<Omit<CapturedLead, 'created'>> {
    const { dealershipId } = context;
    if (vehicleId && vehicleId !== lead.vehicleId)
      await this.workflow.update(dealershipId, lead.id, { vehicleId }, AI);
    if (status && status !== lead.status)
      await this.workflow.update(dealershipId, lead.id, { status }, AI).catch((error) => {
        if (error instanceof ConflictException) throw new ToolError('LEAD_INVALID_TRANSITION');
        throw error;
      });
    if (note) await this.workflow.addNote(dealershipId, lead.id, note, AI);
    return { leadId: lead.id, customerId: lead.customerId, status: status ?? lead.status };
  }

  /** After a sales booking: moves the open lead to APPOINTMENT_SET through valid steps. */
  async markAppointmentSet(context: ToolContext): Promise<string | undefined> {
    const lead = await this.openLead(context.dealershipId, context);
    if (!lead) return undefined;
    for (const status of appointmentSetPath(lead.status) ?? [])
      await this.workflow.update(context.dealershipId, lead.id, { status }, AI);
    return lead.id;
  }

  /** The conversation's open lead id, if any. */
  async openLeadId(context: ToolContext): Promise<string | undefined> {
    return (await this.openLead(context.dealershipId, context))?.id;
  }

  private async openLead(
    dealershipId: string,
    { leadId, customerId }: Pick<ToolContext, 'leadId' | 'customerId'>,
  ) {
    if (!leadId && !customerId) return null;
    return this.prisma.lead.findFirst({
      where: {
        dealershipId,
        status: { in: OPEN_STATUSES },
        OR: [...(leadId ? [{ id: leadId }] : []), ...(customerId ? [{ customerId }] : [])],
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async ownCustomer(dealershipId: string, customerId?: string) {
    if (!customerId) return undefined;
    const found = await this.prisma.customer.count({ where: { id: customerId, dealershipId } });
    return found ? customerId : undefined;
  }

  private async createCustomer(
    context: ToolContext,
    input: CustomerContact & { firstName: string; lastName: string },
  ): Promise<string> {
    const customer = await this.customers.create(context.dealershipId, {
      firstName: input.firstName,
      lastName: input.lastName,
      email: input.email,
      phone: input.phone,
      preferredLocale: context.locale,
    });
    return customer.id;
  }

  async assertVehicle(dealershipId: string, vehicleId: string): Promise<void> {
    if (!(await this.inventory.get(dealershipId, vehicleId)))
      throw new ToolError('VEHICLE_NOT_FOUND');
  }
}
