import { Body, Controller, Get, Put } from '@nestjs/common';
import type { EscalationSettings, IntegrationStatus } from '@dealership/types';
import { z } from 'zod';
import { Audited } from '../audit/audited.decorator.js';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import { EscalationService } from './escalation.service.js';

const assignee = z.string().min(1).max(64).nullable().optional();
const updateEscalationSchema = z.object({
  assignees: z
    .object({ SALES: assignee, SERVICE: assignee, RECEPTION: assignee, FINANCE: assignee })
    .strict(),
});

@Controller()
export class EscalationController {
  constructor(private readonly escalation: EscalationService) {}

  @Get('escalation/settings')
  @RequirePermissions('dealership:manage')
  settings(@CurrentTenant() tenant: TenantContext): Promise<EscalationSettings> {
    return this.escalation.settings(tenant.dealershipId);
  }

  @Put('escalation/settings')
  @RequirePermissions('dealership:manage')
  @Audited('escalation.updated', 'Dealership')
  update(
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(updateEscalationSchema))
    body: z.infer<typeof updateEscalationSchema>,
  ): Promise<EscalationSettings> {
    return this.escalation.update(tenant.dealershipId, body);
  }

  @Get('integrations/status')
  @RequirePermissions('dealership:manage')
  integrations(@CurrentTenant() tenant: TenantContext): Promise<IntegrationStatus> {
    return this.escalation.integrations(tenant.dealershipId);
  }
}
