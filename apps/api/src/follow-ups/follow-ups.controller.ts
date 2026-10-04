import { Body, Controller, Get, Param, Put } from '@nestjs/common';
import type {
  AuthPrincipal,
  FollowUpRuleView,
  FollowUpTrigger,
  NotificationListItem,
} from '@dealership/types';
import { Audited } from '../audit/audited.decorator.js';
import { CurrentPrincipal } from '../auth/current-principal.decorator.js';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import {
  followUpTriggerSchema,
  updateFollowUpRuleSchema,
  type UpdateFollowUpRuleInput,
} from './follow-ups.schemas.js';
import { FollowUpsService } from './follow-ups.service.js';

@Controller()
export class FollowUpsController {
  constructor(private readonly followUps: FollowUpsService) {}

  @Get('follow-ups/rules')
  @RequirePermissions('dealership:manage')
  rules(@CurrentTenant() tenant: TenantContext): Promise<FollowUpRuleView[]> {
    return this.followUps.rules(tenant.dealershipId);
  }

  @Put('follow-ups/rules/:trigger')
  @RequirePermissions('dealership:manage')
  @Audited('follow_up_rule.updated', 'FollowUpRule')
  update(
    @CurrentTenant() tenant: TenantContext,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('trigger', new ZodValidationPipe(followUpTriggerSchema)) trigger: FollowUpTrigger,
    @Body(new ZodValidationPipe(updateFollowUpRuleSchema)) body: UpdateFollowUpRuleInput,
  ): Promise<FollowUpRuleView[]> {
    return this.followUps.updateRule(tenant.dealershipId, principal.userId, trigger, body);
  }

  @Get('notifications')
  @RequirePermissions('dealership:manage')
  messages(@CurrentTenant() tenant: TenantContext): Promise<NotificationListItem[]> {
    return this.followUps.recentMessages(tenant.dealershipId);
  }
}
