import { Body, Controller, Delete, Get, HttpCode, Param, Put } from '@nestjs/common';
import type { AIKeysResponse, AIKeySummary, AIProvider, AuthPrincipal } from '@dealership/types';
import { Audited } from '../audit/audited.decorator.js';
import { CurrentPrincipal } from '../auth/current-principal.decorator.js';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import { aiKeyProviderSchema, saveAIKeySchema, type SaveAIKeyInput } from './ai-keys.schemas.js';
import { AIKeysService } from './ai-keys.service.js';

/** A dealership's own AI provider keys (Stage 8.6). Responses never contain a key. */
@Controller('ai/keys')
export class AIKeysController {
  constructor(private readonly keys: AIKeysService) {}

  @Get()
  @RequirePermissions('dealership:manage')
  list(@CurrentTenant() tenant: TenantContext): Promise<AIKeysResponse> {
    return this.keys.list(tenant.dealershipId);
  }

  /** The audit entry stores the body with `apiKey` redacted. */
  @Put(':provider')
  @RequirePermissions('dealership:manage')
  @Audited('ai_key.saved', 'DealershipAIKey')
  save(
    @CurrentTenant() tenant: TenantContext,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('provider', new ZodValidationPipe(aiKeyProviderSchema)) provider: AIProvider,
    @Body(new ZodValidationPipe(saveAIKeySchema)) body: SaveAIKeyInput,
  ): Promise<AIKeySummary> {
    return this.keys.save(tenant.dealershipId, principal.userId, provider, body.apiKey);
  }

  @Delete(':provider')
  @HttpCode(204)
  @RequirePermissions('dealership:manage')
  @Audited('ai_key.removed', 'DealershipAIKey')
  async remove(
    @CurrentTenant() tenant: TenantContext,
    @Param('provider', new ZodValidationPipe(aiKeyProviderSchema)) provider: AIProvider,
  ): Promise<void> {
    await this.keys.remove(tenant.dealershipId, provider);
  }
}
