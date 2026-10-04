import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import type { CustomerConsentView, NotificationChannel } from '@dealership/types';
import { z } from 'zod';
import { Audited } from '../audit/audited.decorator.js';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import { ConsentService } from './consent.service.js';

const channelSchema = z.enum(['SMS', 'EMAIL']);
const updateConsentSchema = z.object({ status: z.enum(['EXPRESS', 'REVOKED']) }).strict();

@Controller('customers/:customerId/consent')
export class ConsentController {
  constructor(private readonly consent: ConsentService) {}

  @Get()
  @RequirePermissions('customers:read')
  get(
    @CurrentTenant() tenant: TenantContext,
    @Param('customerId') customerId: string,
  ): Promise<CustomerConsentView[]> {
    return this.consent.get(tenant.dealershipId, customerId);
  }

  /** Staff record what the customer told them: consent given, or an opt-out. */
  @Put(':channel')
  @RequirePermissions('customers:manage')
  @Audited('consent.updated', 'CustomerConsent')
  set(
    @CurrentTenant() tenant: TenantContext,
    @Param('customerId') customerId: string,
    @Param('channel', new ZodValidationPipe(channelSchema)) channel: NotificationChannel,
    @Body(new ZodValidationPipe(updateConsentSchema)) body: z.infer<typeof updateConsentSchema>,
  ): Promise<CustomerConsentView[]> {
    return this.consent.set(tenant.dealershipId, customerId, channel, body.status);
  }
}
