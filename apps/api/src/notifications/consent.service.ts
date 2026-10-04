import { Injectable } from '@nestjs/common';
import { setConsent } from '@dealership/database';
import type { CustomerConsentView, NotificationChannel } from '@dealership/types';
import { notFound } from '../common/not-found.js';
import { PrismaService } from '../prisma/prisma.service.js';

const CHANNELS: NotificationChannel[] = ['SMS', 'EMAIL'];

/** Staff view and record a customer's consent to be contacted (CASL). */
@Injectable()
export class ConsentService {
  constructor(private readonly prisma: PrismaService) {}

  async get(dealershipId: string, customerId: string): Promise<CustomerConsentView[]> {
    await this.assertCustomer(dealershipId, customerId);
    const rows = await this.prisma.customerConsent.findMany({
      where: { dealershipId, customerId },
    });
    return CHANNELS.map((channel) => {
      const row = rows.find((r) => r.channel === channel);
      return row
        ? {
            channel,
            status: row.status,
            source: row.source,
            expiresAt: row.expiresAt?.toISOString(),
            updatedAt: row.updatedAt.toISOString(),
          }
        : { channel, status: 'NONE' };
    });
  }

  async set(
    dealershipId: string,
    customerId: string,
    channel: NotificationChannel,
    status: 'EXPRESS' | 'REVOKED',
  ): Promise<CustomerConsentView[]> {
    await this.assertCustomer(dealershipId, customerId);
    await setConsent(this.prisma, dealershipId, customerId, channel, status, 'STAFF');
    return this.get(dealershipId, customerId);
  }

  private async assertCustomer(dealershipId: string, customerId: string): Promise<void> {
    const found = await this.prisma.customer.count({ where: { dealershipId, id: customerId } });
    if (!found) throw notFound('Customer');
  }
}
