import { Inject, Injectable } from '@nestjs/common';
import type { ApiEnv, SecretBox } from '@dealership/config/node';
import {
  openIntegrationCredentials,
  type DataSource,
  type IntegrationConnection,
} from '@dealership/database';
import {
  composeDealershipProvider,
  createRemoteCrmClient,
  DealershipProviderError,
  KeyloopClient,
  KeyloopDealershipProvider,
  MirroredCrmProvider,
  MockDealershipProvider,
  type CrmProvider,
  type DealershipProvider,
  type DmsProvider,
} from '@dealership/integrations';
import type { CrmFieldMapping, IntegrationSide } from '@dealership/types';
import { API_ENV } from '../config/api-env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SchedulingService } from '../scheduling/scheduling.service.js';
import { INTEGRATION_SECRETS } from './integrations.tokens.js';

interface SideChoice {
  provider: DataSource;
  row?: IntegrationConnection;
}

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
    @Inject(INTEGRATION_SECRETS) private readonly box: SecretBox | null,
  ) {}

  async forDealership(dealershipId: string): Promise<DealershipProvider> {
    const choice = await this.choice(dealershipId);
    const dms = await this.dms(choice.DMS, dealershipId);
    const crm =
      choice.CRM.provider === choice.DMS.provider ? dms : await this.crm(choice.CRM, dealershipId);
    return composeDealershipProvider(crm, dms);
  }

  /** One side's system, e.g. to test its connection. */
  async forSide(dealershipId: string, side: IntegrationSide): Promise<CrmProvider | DmsProvider> {
    const choice = (await this.choice(dealershipId))[side];
    return side === 'CRM' ? this.crm(choice, dealershipId) : this.dms(choice, dealershipId);
  }

  /** Each side's connection, else the dealership's original single provider. */
  private async choice(dealershipId: string): Promise<Record<IntegrationSide, SideChoice>> {
    const dealership = await this.prisma.dealership.findUnique({
      where: { id: dealershipId },
      select: { provider: true, integrations: true },
    });
    if (!dealership) throw new DealershipProviderError('NOT_FOUND', 'Dealership not found');
    const sideChoice = (side: IntegrationSide): SideChoice => {
      const row = dealership.integrations.find((c) => c.side === side);
      return row ? { provider: row.provider, row } : { provider: dealership.provider };
    };
    return { CRM: sideChoice('CRM'), DMS: sideChoice('DMS') };
  }

  /** A hosted CRM (HubSpot, Salesforce) mirrored into the local records (Stage 11.7). */
  private async crm({ provider, row }: SideChoice, dealershipId: string): Promise<CrmProvider> {
    if (provider !== 'HUBSPOT' && provider !== 'SALESFORCE')
      return this.dms({ provider, row }, dealershipId);
    const client = createRemoteCrmClient(
      provider,
      await openIntegrationCredentials(this.box, row),
      (row?.fieldMapping as CrmFieldMapping | null) ?? {},
    );
    if (!client)
      throw new DealershipProviderError('UNAVAILABLE', `${provider} has no saved credentials`);
    return new MirroredCrmProvider(await this.mock(dealershipId), client, this.prisma);
  }

  /** The mock and Keyloop serve both sides. */
  private async dms({ provider }: SideChoice, dealershipId: string): Promise<DealershipProvider> {
    if (provider === 'MOCK') return this.mock(dealershipId);
    // Never fall back to mock data for a dealership that expects its real systems.
    if (provider === 'KEYLOOP' && this.env.KEYLOOP_ENABLED)
      return new KeyloopDealershipProvider(new KeyloopClient({}), dealershipId);
    throw new DealershipProviderError('UNAVAILABLE', `${provider} is not available`);
  }

  private async mock(dealershipId: string): Promise<MockDealershipProvider> {
    return new MockDealershipProvider(
      this.prisma,
      dealershipId,
      await this.scheduling.rules(dealershipId),
    );
  }
}
