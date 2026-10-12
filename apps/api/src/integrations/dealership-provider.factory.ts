import { Inject, Injectable } from '@nestjs/common';
import type { SecretBox } from '@dealership/config/node';
import {
  openIntegrationCredentials,
  type DataSource,
  type IntegrationConnection,
} from '@dealership/database';
import {
  composeDealershipProvider,
  createRemoteCrmClient,
  DealershipProviderError,
  MerlinInventoryProvider,
  MirroredCrmProvider,
  MockDealershipProvider,
  SertiDmsProvider,
  SimulatedMerlinClient,
  SimulatedSertiClient,
  type CrmProvider,
  type DealershipProvider,
  type DmsProvider,
  type InventoryProvider,
} from '@dealership/integrations';
import type { CrmFieldMapping, IntegrationSide } from '@dealership/types';
import { PrismaService } from '../prisma/prisma.service.js';
import { SchedulingService } from '../scheduling/scheduling.service.js';
import { INTEGRATION_SECRETS } from './integrations.tokens.js';

interface SideChoice {
  provider: DataSource;
  row?: IntegrationConnection;
}

/**
 * Returns a dealership's systems as one provider, bound to that dealership
 * (ADR-0002): its CRM (HubSpot) for customers and leads, its inventory (Merlin,
 * read live) and its DMS (Serti) for appointments and service history, or the
 * built-in mock for any of them (Stage 11.1). Services never see which products
 * they got.
 */
@Injectable()
export class DealershipProviderFactory {
  /** Merlin and Serti, simulated with test data until their API access exists. One per process. */
  readonly simulated = { merlin: new SimulatedMerlinClient(), serti: new SimulatedSertiClient() };

  constructor(
    private readonly prisma: PrismaService,
    private readonly scheduling: SchedulingService,
    @Inject(INTEGRATION_SECRETS) private readonly box: SecretBox | null,
  ) {}

  async forDealership(dealershipId: string): Promise<DealershipProvider> {
    const choice = await this.choice(dealershipId);
    const mock = await this.mock(dealershipId);
    return composeDealershipProvider(
      await this.crm(choice.CRM, mock),
      this.inventory(choice.INVENTORY, mock),
      this.dms(choice.DMS, mock),
    );
  }

  /** One side's system, e.g. to test its connection. */
  async forSide(
    dealershipId: string,
    side: IntegrationSide,
  ): Promise<CrmProvider | InventoryProvider | DmsProvider> {
    const choice = (await this.choice(dealershipId))[side];
    const mock = await this.mock(dealershipId);
    if (side === 'CRM') return this.crm(choice, mock);
    return side === 'INVENTORY' ? this.inventory(choice, mock) : this.dms(choice, mock);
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
    return {
      CRM: sideChoice('CRM'),
      INVENTORY: sideChoice('INVENTORY'),
      DMS: sideChoice('DMS'),
    };
  }

  /** A hosted CRM (HubSpot) mirrored into the local records (Stage 11.7). */
  private async crm(
    { provider, row }: SideChoice,
    mock: MockDealershipProvider,
  ): Promise<CrmProvider> {
    if (provider === 'MOCK') return mock;
    if (provider !== 'HUBSPOT') throw unavailable(provider);
    const client = createRemoteCrmClient(
      provider,
      await openIntegrationCredentials(this.box, row),
      (row?.fieldMapping as CrmFieldMapping | null) ?? {},
    );
    if (!client)
      throw new DealershipProviderError('UNAVAILABLE', `${provider} has no saved credentials`);
    return new MirroredCrmProvider(mock, client, this.prisma);
  }

  /** Merlin, read live, or the mock's local inventory. */
  private inventory({ provider }: SideChoice, mock: MockDealershipProvider): InventoryProvider {
    if (provider === 'MOCK') return mock;
    if (provider === 'MERLIN')
      return new MerlinInventoryProvider(mock.dealershipId, this.simulated.merlin, this.prisma);
    throw unavailable(provider);
  }

  /** Serti, on top of the dealership's own calendar, or the mock alone. */
  private dms({ provider }: SideChoice, mock: MockDealershipProvider): DmsProvider {
    if (provider === 'MOCK') return mock;
    if (provider === 'SERTI')
      return new SertiDmsProvider(mock.dealershipId, this.simulated.serti, mock, this.prisma);
    throw unavailable(provider);
  }

  private async mock(dealershipId: string): Promise<MockDealershipProvider> {
    return new MockDealershipProvider(
      this.prisma,
      dealershipId,
      await this.scheduling.rules(dealershipId),
    );
  }
}

/** Never fall back to mock data for a dealership that expects its real systems. */
const unavailable = (provider: string) =>
  new DealershipProviderError('UNAVAILABLE', `${provider} is not available`);
