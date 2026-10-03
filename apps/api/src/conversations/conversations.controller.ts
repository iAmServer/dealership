import { Controller, Get, Param, Query } from '@nestjs/common';
import type { ConversationDetail, ConversationListItem, Page } from '@dealership/types';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import { conversationListSchema, type ConversationListParams } from './conversations.schemas.js';
import { ConversationsService } from './conversations.service.js';

@Controller('conversations')
export class ConversationsController {
  constructor(private readonly conversations: ConversationsService) {}

  @Get()
  @RequirePermissions('conversations:read')
  list(
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodValidationPipe(conversationListSchema)) query: ConversationListParams,
  ): Promise<Page<ConversationListItem>> {
    return this.conversations.list(tenant.dealershipId, query);
  }

  @Get(':id')
  @RequirePermissions('conversations:read')
  get(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
  ): Promise<ConversationDetail> {
    return this.conversations.get(tenant.dealershipId, id);
  }
}
