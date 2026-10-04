import { Injectable, Logger } from '@nestjs/common';
import { buildAdfLead, validateAdf } from '@dealership/integrations';
import { createHash } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { NotificationsService } from './notifications.service.js';

/**
 * ADF/XML lead delivery (Stage 11.6): every lead the assistant creates or updates
 * is also emailed to the CRM's lead address, through the `notifications` queue
 * (retries; one message per lead version). Delivery-only: lookups still use the
 * dealership's CRM provider. Never fails the assistant's action.
 */
@Injectable()
export class LeadDeliveryService {
  private readonly logger = new Logger(LeadDeliveryService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
  ) {}

  async deliver(dealershipId: string, leadId: string, status: 'new' | 'resend'): Promise<void> {
    try {
      const lead = await this.prisma.lead.findFirst({
        where: { id: leadId, dealershipId },
        include: {
          customer: true,
          vehicle: true,
          dealership: true,
          activities: {
            where: { type: 'NOTE_ADDED' },
            orderBy: { createdAt: 'asc' },
            select: { note: true },
          },
        },
      });
      const to = lead?.dealership.adfLeadEmail;
      if (!lead || !to) return;
      const xml = buildAdfLead({
        leadId: lead.id,
        status,
        requestedAt: lead.createdAt,
        dealershipName: lead.dealership.name,
        comments: [lead.notes, ...lead.activities.map((a) => a.note)].filter(Boolean).join('\n'),
        customer: {
          firstName: lead.customer.firstName,
          lastName: lead.customer.lastName,
          email: lead.customer.email ?? undefined,
          phone: lead.customer.phone ?? undefined,
          locale: lead.customer.preferredLocale,
        },
        vehicle: lead.vehicle
          ? {
              year: lead.vehicle.year,
              make: lead.vehicle.make,
              model: lead.vehicle.model,
              trim: lead.vehicle.trim ?? undefined,
              vin: lead.vehicle.vin,
              stockNumber: lead.vehicle.stockNumber ?? undefined,
              condition: lead.vehicle.condition,
              price: lead.vehicle.price ? Number(lead.vehicle.price) : undefined,
            }
          : undefined,
      });
      const problems = validateAdf(xml);
      if (problems.length) {
        this.logger.error(`ADF lead ${leadId} is invalid and was not sent: ${problems.join('; ')}`);
        return;
      }
      await this.notifications.enqueue(dealershipId, {
        customerId: lead.customerId,
        channel: 'EMAIL',
        subject: `Lead: ${lead.customer.firstName} ${lead.customer.lastName}`,
        body: xml,
        attachments: [{ filename: 'lead.xml', contentType: 'application/xml', content: xml }],
        purpose: 'lead.adf',
        // One message per content: delivering the same lead information again sends nothing.
        idempotencyKey: `adf:${lead.id}:${createHash('sha256').update(xml).digest('hex').slice(0, 32)}`,
        internal: { to },
      });
    } catch (error) {
      this.logger.error(`ADF lead ${leadId} could not be queued`, error as Error);
    }
  }
}
