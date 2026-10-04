import { BadRequestException, Inject, Injectable } from '@nestjs/common';
import {
  resolveAgentModels,
  resolveModelSettings,
  storedAgentOverrides,
  type AIProviderKeys,
} from '@dealership/ai';
import {
  AI_MODEL_CATALOG,
  AI_PROVIDERS,
  defaultModelFor,
  findAIModel,
  isAIProvider,
} from '@dealership/config';
import type { ApiEnv } from '@dealership/config/node';
import type { Prisma } from '@dealership/database';
import type {
  AgentModelOverrides,
  AgentName,
  AIModelSettings,
  AIProvider,
  AISettingsResponse,
} from '@dealership/types';
import { apiError } from '../common/api-error.js';
import { API_ENV } from '../config/api-env.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { UpdateAISettingsInput } from './ai-settings.schemas.js';

/** Which LLM provider and model each dealership's assistant uses, and how. */
@Injectable()
export class AISettingsService {
  private readonly keys: AIProviderKeys;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(API_ENV) env: ApiEnv,
  ) {
    this.keys = {
      openai: env.OPENAI_API_KEY,
      anthropic: env.ANTHROPIC_API_KEY,
      groq: env.GROQ_API_KEY,
      google: env.GOOGLE_API_KEY,
      mistral: env.MISTRAL_API_KEY,
    };
  }

  /** Platform API keys, for building a dealership's chat model. */
  providerKeys(): AIProviderKeys {
    return this.keys;
  }

  /** The settings a run should use: stored values over platform defaults. */
  async resolve(dealershipId: string): Promise<AIModelSettings> {
    return resolveModelSettings(
      (await this.prisma.aISettings.findUnique({
        where: { dealershipId },
      })) as Partial<AIModelSettings> | null,
    );
  }

  /** Each agent's settings: its override when usable, otherwise the dealership default. */
  async resolveAgents(dealershipId: string): Promise<Record<AgentName, AIModelSettings>> {
    const row = await this.prisma.aISettings.findUnique({ where: { dealershipId } });
    return resolveAgentModels(
      resolveModelSettings(row as Partial<AIModelSettings> | null),
      row?.agentModels,
      (provider) => !!this.keys[provider],
    );
  }

  async get(dealershipId: string): Promise<AISettingsResponse> {
    const row = await this.prisma.aISettings.findUnique({ where: { dealershipId } });
    return {
      settings: resolveModelSettings(row as Partial<AIModelSettings> | null),
      agentModels: storedAgentOverrides(row?.agentModels),
      providers: AI_PROVIDERS.map(({ id, label }) => ({ id, label, configured: !!this.keys[id] })),
      models: [...AI_MODEL_CATALOG],
      isDefault: !row,
    };
  }

  /**
   * Changing the provider without a model picks that provider's default model.
   * Only providers with a platform key, and only catalog models of the provider, are accepted.
   */
  async update(
    dealershipId: string,
    userId: string,
    input: UpdateAISettingsInput,
  ): Promise<AISettingsResponse> {
    const current = await this.resolve(dealershipId);
    const provider = (input.provider ?? current.provider) as AIProvider;
    if (!isAIProvider(provider) || !this.keys[provider])
      throw new BadRequestException(
        apiError('AI_PROVIDER_UNAVAILABLE', `${provider} is not configured on this platform`),
      );
    const providerChanged = provider !== current.provider;
    const model = input.model ?? (providerChanged ? defaultModelFor(provider).id : current.model);
    if (!findAIModel(provider, model))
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
        agentModels: await this.mergeAgentModels(dealershipId, input.agentModels),
      }),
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
      if (!isAIProvider(override.provider) || !this.keys[override.provider])
        throw new BadRequestException(
          apiError(
            'AI_PROVIDER_UNAVAILABLE',
            `${override.provider} is not configured on this platform`,
          ),
        );
      if (!findAIModel(override.provider, override.model))
        throw new BadRequestException(
          apiError(
            'VALIDATION_FAILED',
            `${override.model} is not an available ${override.provider} model`,
            [{ path: `agentModels.${agent}.model`, message: 'Unknown model for this provider' }],
          ),
        );
      merged[agent] = { provider: override.provider, model: override.model };
    }
    return merged as Prisma.InputJsonObject;
  }
}
