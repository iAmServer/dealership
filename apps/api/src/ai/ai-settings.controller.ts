import { Body, Controller, Get, Patch } from '@nestjs/common';
import type { AISettingsResponse, AuthPrincipal } from '@dealership/types';
import { Audited } from '../audit/audited.decorator.js';
import { CurrentPrincipal } from '../auth/current-principal.decorator.js';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import { updateAISettingsSchema, type UpdateAISettingsInput } from './ai-settings.schemas.js';
import { AISettingsService } from './ai-settings.service.js';

@Controller('ai/settings')
export class AISettingsController {
  constructor(private readonly settings: AISettingsService) {}

  @Get()
  @RequirePermissions('dealership:manage')
  get(@CurrentTenant() tenant: TenantContext): Promise<AISettingsResponse> {
    return this.settings.get(tenant.dealershipId);
  }

  @Patch()
  @RequirePermissions('dealership:manage')
  @Audited('ai_settings.updated', 'AISettings')
  update(
    @CurrentTenant() tenant: TenantContext,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Body(new ZodValidationPipe(updateAISettingsSchema)) body: UpdateAISettingsInput,
  ): Promise<AISettingsResponse> {
    return this.settings.update(tenant.dealershipId, principal.userId, body);
  }
}
