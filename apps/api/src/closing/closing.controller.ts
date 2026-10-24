import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
import type {
  AuthPrincipal,
  ClosingSettings,
  LeadClosing,
  ProtectionProduct,
} from '@dealership/types';
import { Audited } from '../audit/audited.decorator.js';
import { CurrentPrincipal } from '../auth/current-principal.decorator.js';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import {
  protectionProductSchema,
  updateClosingSettingsSchema,
  updateProtectionProductSchema,
  type ProtectionProductInput,
  type UpdateClosingSettingsInput,
  type UpdateProtectionProductInput,
} from './closing.schemas.js';
import { ClosingService } from './closing.service.js';

/** Settings → Closing and a lead's agreed deal (Stage 5.3). */
@Controller()
export class ClosingController {
  constructor(private readonly closing: ClosingService) {}

  @Get('closing/settings')
  @RequirePermissions('dealership:read')
  settings(@CurrentTenant() tenant: TenantContext): Promise<ClosingSettings> {
    return this.closing.settings(tenant.dealershipId);
  }

  @Put('closing/settings')
  @RequirePermissions('dealership:manage')
  @Audited('closingSettings.updated', 'Dealership')
  updateSettings(
    @CurrentTenant() tenant: TenantContext,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Body(new ZodValidationPipe(updateClosingSettingsSchema)) body: UpdateClosingSettingsInput,
  ): Promise<ClosingSettings> {
    return this.closing.updateSettings(tenant.dealershipId, body, principal.userId);
  }

  @Get('closing/products')
  @RequirePermissions('dealership:read')
  products(@CurrentTenant() tenant: TenantContext): Promise<ProtectionProduct[]> {
    return this.closing.products(tenant.dealershipId);
  }

  @Post('closing/products')
  @RequirePermissions('dealership:manage')
  @Audited('protectionProduct.created', 'ProtectionProduct')
  createProduct(
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(protectionProductSchema)) body: ProtectionProductInput,
  ): Promise<ProtectionProduct> {
    return this.closing.createProduct(tenant.dealershipId, body);
  }

  @Patch('closing/products/:id')
  @RequirePermissions('dealership:manage')
  @Audited('protectionProduct.updated', 'ProtectionProduct')
  updateProduct(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateProtectionProductSchema)) body: UpdateProtectionProductInput,
  ): Promise<ProtectionProduct> {
    return this.closing.updateProduct(tenant.dealershipId, id, body);
  }

  @Delete('closing/products/:id')
  @HttpCode(204)
  @RequirePermissions('dealership:manage')
  @Audited('protectionProduct.deleted', 'ProtectionProduct')
  deleteProduct(@CurrentTenant() tenant: TenantContext, @Param('id') id: string): Promise<void> {
    return this.closing.deleteProduct(tenant.dealershipId, id);
  }

  @Get('leads/:id/closing')
  @RequirePermissions('leads:read')
  leadClosing(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
  ): Promise<LeadClosing> {
    return this.closing.leadClosing(tenant.dealershipId, id);
  }
}
