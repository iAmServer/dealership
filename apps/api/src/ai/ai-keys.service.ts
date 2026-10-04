import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  type OnModuleInit,
} from '@nestjs/common';
import type { AIProviderKeys } from '@dealership/ai';
import { AI_PROVIDERS, isAIProvider } from '@dealership/config';
import type { ApiEnv, SecretBox } from '@dealership/config/node';
import type { DealershipAIKey } from '@dealership/database';
import type { AIKeySource, AIKeysResponse, AIKeySummary, AIProvider } from '@dealership/types';
import { apiError } from '../common/api-error.js';
import { API_ENV } from '../config/api-env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AIKeyVerifier } from './ai-key-check.js';
import { AI_KEY_VERIFIER, SECRET_BOX } from './ai.tokens.js';

/** Associated data: a sealed key only opens for the dealership and provider it was saved for. */
const contextOf = (dealershipId: string, provider: string) => `ai-key:${dealershipId}:${provider}`;

const toSummary = (row: DealershipAIKey): AIKeySummary => ({
  provider: row.provider as AIProvider,
  last4: row.last4,
  status: row.status,
  lastVerifiedAt: row.lastVerifiedAt?.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});

/**
 * API keys for the AI providers (Stage 8.6, ADR-0008): the platform's from the
 * environment, and each dealership's own, sealed at rest. A dealership's key wins
 * over the platform's; the platform's is used only when the platform allows it.
 * Keys are decrypted only in `keysFor`, never returned, logged or audited.
 */
@Injectable()
export class AIKeysService implements OnModuleInit {
  private readonly logger = new Logger(AIKeysService.name);
  private readonly platform: AIProviderKeys;
  private readonly allowPlatform: boolean;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(API_ENV) env: ApiEnv,
    @Inject(SECRET_BOX) private readonly box: SecretBox | null,
    @Inject(AI_KEY_VERIFIER) private readonly verify: AIKeyVerifier,
  ) {
    this.platform = {
      openai: env.OPENAI_API_KEY,
      anthropic: env.ANTHROPIC_API_KEY,
      groq: env.GROQ_API_KEY,
      google: env.GOOGLE_API_KEY,
      mistral: env.MISTRAL_API_KEY,
    };
    this.allowPlatform = env.ALLOW_PLATFORM_AI_KEYS;
  }

  /** After a master key rotation, moves every stored key to the active master key. */
  async onModuleInit(): Promise<void> {
    if (!this.box) return;
    const stale = await this.prisma.dealershipAIKey.findMany({
      where: { keyId: { not: this.box.activeKeyId } },
    });
    for (const row of stale) {
      try {
        const sealed = await this.box.rewrap(row);
        await this.prisma.dealershipAIKey.update({ where: { id: row.id }, data: sealed });
      } catch {
        this.logger.warn(`Could not rewrap the ${row.provider} key of ${row.dealershipId}`);
      }
    }
  }

  /** Which providers the dealership can use, and whose key. Nothing is decrypted. */
  async sources(dealershipId: string): Promise<Partial<Record<AIProvider, AIKeySource>>> {
    const sources: Partial<Record<AIProvider, AIKeySource>> = {};
    if (this.allowPlatform)
      for (const { id } of AI_PROVIDERS) if (this.platform[id]) sources[id] = 'PLATFORM';
    for (const provider of await this.usableProviders(dealershipId))
      sources[provider] = 'DEALERSHIP';
    return sources;
  }

  /**
   * The keys a run uses: the dealership's own over the platform's (when allowed).
   * A rejected (INVALID) key counts as none, so the platform's applies if allowed.
   */
  async keysFor(dealershipId: string): Promise<AIProviderKeys> {
    const keys: AIProviderKeys = this.allowPlatform ? { ...this.platform } : {};
    if (!this.box) return keys;
    const rows = await this.prisma.dealershipAIKey.findMany({
      where: { dealershipId, status: { not: 'INVALID' } },
    });
    for (const row of rows) {
      if (!isAIProvider(row.provider)) continue;
      try {
        keys[row.provider] = await this.box.open(row, contextOf(dealershipId, row.provider));
      } catch {
        // Unusable like a revoked key: the platform's applies when allowed.
        this.logger.warn(`The ${row.provider} key of ${dealershipId} could not be decrypted`);
      }
    }
    return keys;
  }

  async list(dealershipId: string): Promise<AIKeysResponse> {
    const rows = await this.prisma.dealershipAIKey.findMany({
      where: { dealershipId },
      orderBy: { provider: 'asc' },
    });
    return {
      keys: rows.filter((row) => isAIProvider(row.provider)).map(toSummary),
      canStoreKeys: !!this.box,
      platformKeysAllowed: this.allowPlatform,
    };
  }

  /** Checks the key with the provider, then seals and stores it (replacing any previous one). */
  async save(
    dealershipId: string,
    userId: string,
    provider: AIProvider,
    apiKey: string,
  ): Promise<AIKeySummary> {
    if (!this.box)
      throw new ServiceUnavailableException(
        apiError('SECRETS_UNAVAILABLE', 'No master key is configured for secrets'),
      );
    const check = await this.verify(provider, apiKey).catch(() => 'UNREACHABLE' as const);
    if (check === 'INVALID')
      throw new BadRequestException(apiError('AI_KEY_INVALID', `${provider} rejected the key`));
    const sealed = await this.box.seal(apiKey, contextOf(dealershipId, provider));
    const data = {
      ...sealed,
      last4: apiKey.slice(-4),
      status: check === 'VALID' ? ('ACTIVE' as const) : ('UNVERIFIED' as const),
      lastVerifiedAt: check === 'VALID' ? new Date() : null,
      updatedById: userId,
    };
    const row = await this.prisma.dealershipAIKey.upsert({
      where: { dealershipId_provider: { dealershipId, provider } },
      create: { dealershipId, provider, ...data },
      update: data,
    });
    return toSummary(row);
  }

  async remove(dealershipId: string, provider: AIProvider): Promise<void> {
    const { count } = await this.prisma.dealershipAIKey.deleteMany({
      where: { dealershipId, provider },
    });
    if (!count) throw new NotFoundException(apiError('NOT_FOUND', `No ${provider} key`));
  }

  /** The provider refused the dealership's key (revoked): stop using it until it's replaced. */
  async markRejected(dealershipId: string, provider: AIProvider): Promise<void> {
    const { count } = await this.prisma.dealershipAIKey.updateMany({
      where: { dealershipId, provider, status: { not: 'INVALID' } },
      data: { status: 'INVALID' },
    });
    if (count) this.logger.warn(`${provider} rejected the key of ${dealershipId}; marked invalid`);
  }

  private async usableProviders(dealershipId: string): Promise<AIProvider[]> {
    if (!this.box) return [];
    const rows = await this.prisma.dealershipAIKey.findMany({
      where: { dealershipId, status: { not: 'INVALID' } },
      select: { provider: true },
    });
    return rows.map((row) => row.provider).filter(isAIProvider);
  }
}
