import { Body, Controller, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import type { AuthPrincipal, IntegrationSide, IntegrationsResponse } from '@dealership/types';
import { Audited } from '../audit/audited.decorator.js';
import { CurrentPrincipal } from '../auth/current-principal.decorator.js';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import {
  integrationSideSchema,
  updateIntegrationSchema,
  updateLeadDeliverySchema,
  type UpdateIntegrationInput,
} from './integrations.schemas.js';
import { IntegrationsService } from './integrations.service.js';

@Controller('integrations')
export class IntegrationsController {
  constructor(private readonly integrations: IntegrationsService) {}

  @Get()
  @RequirePermissions('dealership:manage')
  list(@CurrentTenant() tenant: TenantContext): Promise<IntegrationsResponse> {
    return this.integrations.list(tenant.dealershipId);
  }

  @Put('lead-delivery')
  @RequirePermissions('dealership:manage')
  @Audited('integration.lead_delivery_updated', 'Dealership')
  updateLeadDelivery(
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(updateLeadDeliverySchema)) body: { adfEmail: string | null },
  ): Promise<IntegrationsResponse> {
    return this.integrations.updateLeadDelivery(tenant.dealershipId, body.adfEmail);
  }

  /** The audit entry stores the body with `credentials` redacted. */
  @Put(':side')
  @RequirePermissions('dealership:manage')
  @Audited('integration.updated', 'IntegrationConnection')
  update(
    @CurrentTenant() tenant: TenantContext,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('side', new ZodValidationPipe(integrationSideSchema)) side: IntegrationSide,
    @Body(new ZodValidationPipe(updateIntegrationSchema)) body: UpdateIntegrationInput,
  ): Promise<IntegrationsResponse> {
    return this.integrations.update(tenant.dealershipId, principal.userId, side, body);
  }

  @Post(':side/test')
  @HttpCode(200)
  @RequirePermissions('dealership:manage')
  @Audited('integration.tested', 'IntegrationConnection')
  test(
    @CurrentTenant() tenant: TenantContext,
    @Param('side', new ZodValidationPipe(integrationSideSchema)) side: IntegrationSide,
  ): Promise<IntegrationsResponse> {
    return this.integrations.test(tenant.dealershipId, side);
  }
}
