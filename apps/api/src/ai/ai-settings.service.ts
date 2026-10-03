import { Injectable } from '@nestjs/common';
import { resolveModelSettings } from '@dealership/ai';
import { AI_MODELS } from '@dealership/config';
import type { AIModelSettings, AISettingsResponse } from '@dealership/types';
import { PrismaService } from '../prisma/prisma.service.js';
import type { UpdateAISettingsInput } from './ai-settings.schemas.js';

/** Which model each dealership's assistant uses, and how (Stage 4.1). */
@Injectable()
export class AISettingsService {
  constructor(private readonly prisma: PrismaService) {}

  /** The settings a run should use: stored values over platform defaults. */
  async resolve(dealershipId: string): Promise<AIModelSettings> {
    return resolveModelSettings(
      await this.prisma.aISettings.findUnique({ where: { dealershipId } }),
    );
  }

  async get(dealershipId: string): Promise<AISettingsResponse> {
    const row = await this.prisma.aISettings.findUnique({ where: { dealershipId } });
    return { settings: resolveModelSettings(row), models: [...AI_MODELS], isDefault: !row };
  }

  async update(
    dealershipId: string,
    userId: string,
    input: UpdateAISettingsInput,
  ): Promise<AISettingsResponse> {
    const settings = { ...(await this.resolve(dealershipId)), ...input };
    await this.prisma.aISettings.upsert({
      where: { dealershipId },
      create: { dealershipId, ...settings, updatedById: userId },
      update: { ...settings, updatedById: userId },
    });
    return this.get(dealershipId);
  }
}
