import {
  BadRequestException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import {
  findIntegrationProvider,
  INTEGRATION_PROVIDERS,
  integrationCredentialContext,
} from '@dealership/config';
import type { ApiEnv, SecretBox } from '@dealership/config/node';
import type { DataSource, IntegrationConnection } from '@dealership/database';
import type {
  IntegrationConnectionView,
  IntegrationProviderInfo,
  IntegrationSide,
  IntegrationsResponse,
} from '@dealership/types';
import { apiError } from '../common/api-error.js';
import { API_ENV } from '../config/api-env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DealershipProviderFactory } from './dealership-provider.factory.js';
import type { UpdateIntegrationInput } from './integrations.schemas.js';
import { INTEGRATION_SECRETS } from './integrations.tokens.js';

const toView = (row: IntegrationConnection): IntegrationConnectionView => ({
  side: row.side,
  provider: row.provider,
  status: row.status,
  savedFields: row.savedFields,
  lastTestedAt: row.lastTestedAt?.toISOString(),
  lastSyncAt: row.lastSyncAt?.toISOString(),
  lastError: row.lastError ?? undefined,
});

/**
 * Settings → Integrations (Stage 11.1): which CRM and DMS a dealership uses, their
 * credentials (sealed like AI keys, ADR-0008, never returned), and connection tests.
 */
@Injectable()
export class IntegrationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly providers: DealershipProviderFactory,
    @Inject(API_ENV) private readonly env: ApiEnv,
    @Inject(INTEGRATION_SECRETS) private readonly box: SecretBox | null,
  ) {}

  /** Keyloop becomes available only when the platform switches it on. */
  catalog(): IntegrationProviderInfo[] {
    return INTEGRATION_PROVIDERS.map((provider) =>
      provider.id === 'KEYLOOP' && this.env.KEYLOOP_ENABLED
        ? { ...provider, availability: 'AVAILABLE' }
        : provider,
    );
  }

  async list(dealershipId: string): Promise<IntegrationsResponse> {
    const dealership = await this.prisma.dealership.findUniqueOrThrow({
      where: { id: dealershipId },
      select: { provider: true, integrations: true, adfLeadEmail: true },
    });
    const view = (side: IntegrationSide): IntegrationConnectionView => {
      const row = dealership.integrations.find((c) => c.side === side);
      return row
        ? toView(row)
        : { side, provider: dealership.provider, status: 'NOT_TESTED', savedFields: [] };
    };
    return {
      connections: { CRM: view('CRM'), DMS: view('DMS') },
      providers: this.catalog(),
      canStoreCredentials: !!this.box,
      leadDelivery: { adfEmail: dealership.adfLeadEmail ?? undefined },
    };
  }

  async update(
    dealershipId: string,
    userId: string,
    side: IntegrationSide,
    input: UpdateIntegrationInput,
  ): Promise<IntegrationsResponse> {
    const info = this.catalog().find((p) => p.id === input.provider);
    if (!info || !info.sides.includes(side) || info.availability !== 'AVAILABLE')
      throw new BadRequestException(
        apiError('INTEGRATION_UNAVAILABLE', `${input.provider} can't be used for the ${side} yet`),
      );
    const where = { dealershipId_side: { dealershipId, side } };
    const current = await this.prisma.integrationConnection.findUnique({ where });
    const sealed = await this.sealCredentials(dealershipId, side, current, input);
    const changedProvider = current?.provider !== input.provider;
    const data = {
      provider: input.provider as DataSource,
      ...sealed,
      status: 'NOT_TESTED' as const,
      lastError: null,
      ...(changedProvider && { syncCursor: null, lastSyncAt: null, lastTestedAt: null }),
      updatedById: userId,
    };
    await this.prisma.integrationConnection.upsert({
      where,
      create: { dealershipId, side, ...data },
      update: data,
    });
    return this.list(dealershipId);
  }

  /** ADF/XML copies of the assistant's leads go to this address (Stage 11.6); null turns them off. */
  async updateLeadDelivery(
    dealershipId: string,
    adfEmail: string | null,
  ): Promise<IntegrationsResponse> {
    await this.prisma.dealership.update({
      where: { id: dealershipId },
      data: { adfLeadEmail: adfEmail },
    });
    return this.list(dealershipId);
  }

  /** Calls the system with the saved settings; the result is kept for the dashboard. */
  async test(dealershipId: string, side: IntegrationSide): Promise<IntegrationsResponse> {
    let lastError: string | null = null;
    try {
      const provider = await this.providers.forSide(dealershipId, side);
      await provider.testConnection?.();
    } catch (error) {
      lastError = (error instanceof Error ? error.message : String(error)).slice(0, 500);
    }
    const { provider } = (await this.list(dealershipId)).connections[side];
    const data = {
      status: lastError ? ('ERROR' as const) : ('CONNECTED' as const),
      lastError,
      lastTestedAt: new Date(),
    };
    await this.prisma.integrationConnection.upsert({
      where: { dealershipId_side: { dealershipId, side } },
      create: { dealershipId, side, provider: provider as DataSource, ...data },
      update: data,
    });
    return this.list(dealershipId);
  }

  /** The saved credentials for a side, decrypted for a provider client. */
  async credentials(dealershipId: string, side: IntegrationSide): Promise<Record<string, string>> {
    const row = await this.prisma.integrationConnection.findUnique({
      where: { dealershipId_side: { dealershipId, side } },
    });
    return this.open(dealershipId, side, row);
  }

  /** New values over the saved ones (same provider only); every field must end up set. */
  private async sealCredentials(
    dealershipId: string,
    side: IntegrationSide,
    current: IntegrationConnection | null,
    input: UpdateIntegrationInput,
  ) {
    const fields = findIntegrationProvider(input.provider)!.credentialFields;
    if (!fields.length) return { ciphertext: null, keyId: null, savedFields: [] };
    const unknown = Object.keys(input.credentials ?? {}).filter(
      (name) => !fields.some((field) => field.name === name),
    );
    if (unknown.length)
      throw new BadRequestException(
        apiError('VALIDATION_FAILED', `Unknown credential fields: ${unknown.join(', ')}`),
      );
    if (!this.box)
      throw new ServiceUnavailableException(
        apiError('SECRETS_UNAVAILABLE', 'No master key is configured for secrets'),
      );
    const saved =
      current?.provider === input.provider ? await this.open(dealershipId, side, current) : {};
    const values = { ...saved, ...input.credentials };
    const missing = fields.filter((field) => !values[field.name]).map((field) => field.name);
    if (missing.length)
      throw new BadRequestException(
        apiError(
          'VALIDATION_FAILED',
          `Missing credential fields: ${missing.join(', ')}`,
          missing.map((path) => ({ path: `credentials.${path}`, message: 'Required' })),
        ),
      );
    const sealed = await this.box.seal(
      JSON.stringify(values),
      integrationCredentialContext(dealershipId, side, input.provider),
    );
    return { ...sealed, savedFields: Object.keys(values) };
  }

  private async open(
    dealershipId: string,
    side: IntegrationSide,
    row: IntegrationConnection | null,
  ): Promise<Record<string, string>> {
    if (!row?.ciphertext || !row.keyId || !this.box) return {};
    const json = await this.box.open(
      { ciphertext: row.ciphertext, keyId: row.keyId },
      integrationCredentialContext(dealershipId, side, row.provider),
    );
    return JSON.parse(json) as Record<string, string>;
  }
}
