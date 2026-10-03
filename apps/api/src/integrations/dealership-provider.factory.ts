import { Inject, Injectable } from '@nestjs/common';
import type { ApiEnv } from '@dealership/config/node';
import {
  DealershipProviderError,
  KeyloopClient,
  KeyloopDealershipProvider,
  MockDealershipProvider,
  type DealershipProvider,
} from '@dealership/integrations';
import { API_ENV } from '../config/api-env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SchedulingService } from '../scheduling/scheduling.service.js';

/**
 * Returns the provider configured for a dealership, bound to that dealership
 * (ADR-0002). Services ask for a provider with the tenant's id and never see
 * which implementation they got.
 */
@Injectable()
export class DealershipProviderFactory {
  constructor(
    private readonly prisma: PrismaService,
    private readonly scheduling: SchedulingService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  async forDealership(dealershipId: string): Promise<DealershipProvider> {
    const dealership = await this.prisma.dealership.findUnique({
      where: { id: dealershipId },
      select: { provider: true },
    });
    if (!dealership) throw new DealershipProviderError('NOT_FOUND', 'Dealership not found');

    if (dealership.provider === 'KEYLOOP') {
      // Never fall back to mock data for a dealership that expects its real DMS.
      if (!this.env.KEYLOOP_ENABLED) {
        throw new DealershipProviderError(
          'UNAVAILABLE',
          'Keyloop is configured but KEYLOOP_ENABLED is false',
        );
      }
      return new KeyloopDealershipProvider(new KeyloopClient({}), dealershipId);
    }
    return new MockDealershipProvider(
      this.prisma,
      dealershipId,
      await this.scheduling.rules(dealershipId),
    );
  }
}
