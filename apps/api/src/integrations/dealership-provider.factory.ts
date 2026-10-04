import { Inject, Injectable } from '@nestjs/common';
import type { ApiEnv } from '@dealership/config/node';
import type { DataSource } from '@dealership/database';
import {
  composeDealershipProvider,
  DealershipProviderError,
  KeyloopClient,
  KeyloopDealershipProvider,
  MockDealershipProvider,
  type CrmProvider,
  type DealershipProvider,
  type DmsProvider,
} from '@dealership/integrations';
import type { IntegrationSide } from '@dealership/types';
import { API_ENV } from '../config/api-env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SchedulingService } from '../scheduling/scheduling.service.js';

/**
 * Returns a dealership's systems as one provider, bound to that dealership
 * (ADR-0002): its CRM for customers and leads, its DMS for inventory, appointments
 * and service history (Stage 11.1). Services never see which products they got.
 */
@Injectable()
export class DealershipProviderFactory {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scheduling: SchedulingService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  async forDealership(dealershipId: string): Promise<DealershipProvider> {
    const choice = await this.choice(dealershipId);
    const crm = await this.create(choice.CRM, dealershipId);
    const dms = choice.DMS === choice.CRM ? crm : await this.create(choice.DMS, dealershipId);
    return composeDealershipProvider(crm, dms);
  }

  /** One side's system, e.g. to test its connection. */
  async forSide(dealershipId: string, side: IntegrationSide): Promise<CrmProvider | DmsProvider> {
    return this.create((await this.choice(dealershipId))[side], dealershipId);
  }

  /** Each side's connection, else the dealership's original single provider. */
  private async choice(dealershipId: string): Promise<Record<IntegrationSide, DataSource>> {
    const dealership = await this.prisma.dealership.findUnique({
      where: { id: dealershipId },
      select: { provider: true, integrations: { select: { side: true, provider: true } } },
    });
    if (!dealership) throw new DealershipProviderError('NOT_FOUND', 'Dealership not found');
    const sideProvider = (side: IntegrationSide) =>
      dealership.integrations.find((c) => c.side === side)?.provider ?? dealership.provider;
    return { CRM: sideProvider('CRM'), DMS: sideProvider('DMS') };
  }

  private async create(provider: DataSource, dealershipId: string): Promise<DealershipProvider> {
    if (provider === 'MOCK')
      return new MockDealershipProvider(
        this.prisma,
        dealershipId,
        await this.scheduling.rules(dealershipId),
      );
    // Never fall back to mock data for a dealership that expects its real systems.
    if (provider === 'KEYLOOP' && this.env.KEYLOOP_ENABLED)
      return new KeyloopDealershipProvider(new KeyloopClient({}), dealershipId);
    throw new DealershipProviderError('UNAVAILABLE', `${provider} is not available`);
  }
}
