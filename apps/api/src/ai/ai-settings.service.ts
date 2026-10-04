import { BadRequestException, Injectable } from '@nestjs/common';
import {
  activeAgentOverrides,
  resolveAgentModels,
  resolveModelSettings,
  storedAgentOverrides,
} from '@dealership/ai';
import {
  AI_MODEL_CATALOG,
  AI_PROVIDERS,
  defaultModelFor,
  findAIModel,
  isAIProvider,
} from '@dealership/config';
import type { Prisma } from '@dealership/database';
import type {
  AgentModelOverride,
  AgentModelOverrides,
  AgentName,
  AIKeySource,
  AIModelSettings,
  AIProvider,
  AISettingsResponse,
  ResolvedAIModels,
} from '@dealership/types';
import { apiError } from '../common/api-error.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { UpdateAISettingsInput } from './ai-settings.schemas.js';
import { AIKeysService } from './ai-keys.service.js';

type KeySources = Partial<Record<AIProvider, AIKeySource>>;

/** Which LLM provider and model each dealership's assistant uses, and how. */
@Injectable()
export class AISettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly keys: AIKeysService,
  ) {}

  /** The settings a run should use: stored values over platform defaults. */
  async resolve(dealershipId: string): Promise<AIModelSettings> {
    return resolveModelSettings(
      (await this.prisma.aISettings.findUnique({
        where: { dealershipId },
      })) as Partial<AIModelSettings> | null,
    );
  }

  /**
   * What a run uses: each agent's settings (its override when usable and the
   * dealership doesn't use one model for everything, otherwise the default), and the backup model when one is set and its provider has a key
   * (the dealership's own, or the platform's when allowed).
   */
  async resolveModels(dealershipId: string): Promise<ResolvedAIModels> {
    const row = await this.prisma.aISettings.findUnique({ where: { dealershipId } });
    const defaults = resolveModelSettings(row as Partial<AIModelSettings> | null);
    const sources = await this.keys.sources(dealershipId);
    const usable = (provider: AIProvider) => !!sources[provider];
    const backup = backupOf(row);
    return {
      agents: resolveAgentModels(defaults, activeAgentOverrides(row), usable),
      backup: backup && usable(backup.provider) ? { ...defaults, ...backup } : null,
    };
  }

  async get(dealershipId: string): Promise<AISettingsResponse> {
    const row = await this.prisma.aISettings.findUnique({ where: { dealershipId } });
    const sources = await this.keys.sources(dealershipId);
    return {
      settings: resolveModelSettings(row as Partial<AIModelSettings> | null),
      agentModels: storedAgentOverrides(row?.agentModels),
      backup: backupOf(row),
      singleModel: row?.singleModel ?? false,
      providers: AI_PROVIDERS.map(({ id, label, main }) => ({
        id,
        label,
        main,
        configured: !!sources[id],
        keySource: sources[id],
      })),
      models: [...AI_MODEL_CATALOG],
      isDefault: !row,
    };
  }

  /**
   * Changing the provider without a model picks that provider's default model.
   * A new default must be a catalog model of a provider with a key for this dealership.
   */
  async update(
    dealershipId: string,
    userId: string,
    input: UpdateAISettingsInput,
  ): Promise<AISettingsResponse> {
    const current = await this.resolve(dealershipId);
    const sources = await this.keys.sources(dealershipId);
    const provider = (input.provider ?? current.provider) as AIProvider;
    // The default model is checked only when it changes: other settings (the mode,
    // per-agent models, the backup) can be saved while its provider has no key.
    const changingDefault = input.provider !== undefined || input.model !== undefined;
    if (changingDefault && (!isAIProvider(provider) || !sources[provider]))
      throw new BadRequestException(
        apiError('AI_PROVIDER_UNAVAILABLE', `${provider} is not configured on this platform`),
      );
    const providerChanged = provider !== current.provider;
    const model = input.model ?? (providerChanged ? defaultModelFor(provider).id : current.model);
    if (changingDefault && !findAIModel(provider, model))
      throw new BadRequestException(
        apiError('VALIDATION_FAILED', `${model} is not an available ${provider} model`, [
          { path: 'model', message: 'Unknown model for this provider' },
        ]),
      );
    const settings = {
      provider,
      model,
      temperature: input.temperature ?? current.temperature,
      maxOutputTokens: input.maxOutputTokens ?? current.maxOutputTokens,
      ...(input.agentModels && {
        agentModels: await this.mergeAgentModels(dealershipId, input.agentModels, sources),
      }),
      ...(input.backup !== undefined && this.backupFields(input.backup, provider, sources)),
      ...(input.singleModel !== undefined && { singleModel: input.singleModel }),
    };
    await this.prisma.aISettings.upsert({
      where: { dealershipId },
      create: { dealershipId, ...settings, updatedById: userId },
      update: { ...settings, updatedById: userId },
    });
    return this.get(dealershipId);
  }

  /** Validates each override like the default model; `null` drops the agent's override. */
  private async mergeAgentModels(
    dealershipId: string,
    changes: NonNullable<UpdateAISettingsInput['agentModels']>,
    sources: KeySources,
  ): Promise<Prisma.InputJsonObject> {
    const row = await this.prisma.aISettings.findUnique({ where: { dealershipId } });
    const merged: AgentModelOverrides = storedAgentOverrides(row?.agentModels);
    for (const [agent, override] of Object.entries(changes) as [
      AgentName,
      { provider: string; model: string } | null,
    ][]) {
      if (!override) {
        delete merged[agent];
        continue;
      }
      this.assertUsable(override, `agentModels.${agent}.model`, sources);
      merged[agent] = { provider: override.provider, model: override.model };
    }
    return merged as Prisma.InputJsonObject;
  }

  /** The backup columns; it must be usable and from another provider than the default. */
  private backupFields(
    backup: { provider: string; model: string } | null,
    provider: AIProvider,
    sources: KeySources,
  ) {
    if (!backup) return { backupProvider: null, backupModel: null };
    this.assertUsable(backup, 'backup.model', sources);
    if (backup.provider === provider)
      throw new BadRequestException(
        apiError('VALIDATION_FAILED', 'The backup must use another provider than the default', [
          { path: 'backup.provider', message: 'Same provider as the default model' },
        ]),
      );
    return { backupProvider: backup.provider, backupModel: backup.model };
  }

  /** A provider with a key for this dealership, and a catalog model of that provider. */
  private assertUsable(
    choice: { provider: string; model: string },
    path: string,
    sources: KeySources,
  ): asserts choice is AgentModelOverride {
    if (!isAIProvider(choice.provider) || !sources[choice.provider])
      throw new BadRequestException(
        apiError(
          'AI_PROVIDER_UNAVAILABLE',
          `${choice.provider} is not configured on this platform`,
        ),
      );
    if (!findAIModel(choice.provider, choice.model))
      throw new BadRequestException(
        apiError(
          'VALIDATION_FAILED',
          `${choice.model} is not an available ${choice.provider} model`,
          [{ path, message: 'Unknown model for this provider' }],
        ),
      );
  }
}

/** The stored backup, when both columns hold a catalog model. */
function backupOf(
  row: { backupProvider: string | null; backupModel: string | null } | null,
): AgentModelOverride | null {
  const provider = row?.backupProvider;
  const model = row?.backupModel;
  return provider && model && isAIProvider(provider) && findAIModel(provider, model)
    ? { provider, model }
    : null;
}
