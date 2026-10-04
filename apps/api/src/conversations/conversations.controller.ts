import { Body, Controller, Get, HttpCode, Param, Post, Put, Query } from '@nestjs/common';
import type {
  AuthPrincipal,
  ConversationDetail,
  ConversationListItem,
  Page,
} from '@dealership/types';
import { Audited } from '../audit/audited.decorator.js';
import { CurrentPrincipal } from '../auth/current-principal.decorator.js';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import { ConversationInboxService } from './conversation-inbox.service.js';
import {
  assignConversationSchema,
  conversationListSchema,
  staffReplySchema,
  type AssignConversationInput,
  type ConversationListParams,
  type StaffReplyInput,
} from './conversations.schemas.js';
import { ConversationsService } from './conversations.service.js';

@Controller('conversations')
export class ConversationsController {
  constructor(
    private readonly conversations: ConversationsService,
    private readonly inbox: ConversationInboxService,
  ) {}

  @Get()
  @RequirePermissions('conversations:read')
  list(
    @CurrentTenant() tenant: TenantContext,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Query(new ZodValidationPipe(conversationListSchema)) query: ConversationListParams,
  ): Promise<Page<ConversationListItem>> {
    const assignedUserId = query.assignedUserId === 'me' ? principal.userId : query.assignedUserId;
    return this.conversations.list(tenant.dealershipId, { ...query, assignedUserId });
  }

  @Get(':id')
  @RequirePermissions('conversations:read')
  get(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
  ): Promise<ConversationDetail> {
    return this.conversations.get(tenant.dealershipId, id);
  }

  @Post(':id/take-over')
  @HttpCode(200)
  @RequirePermissions('conversations:manage')
  @Audited('conversation.take_over', 'Conversation')
  takeOver(
    @CurrentTenant() tenant: TenantContext,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('id') id: string,
  ): Promise<ConversationDetail> {
    return this.inbox.takeOver(tenant.dealershipId, id, principal);
  }

  @Put(':id/assignment')
  @RequirePermissions('conversations:manage')
  @Audited('conversation.assign', 'Conversation')
  assign(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(assignConversationSchema)) body: AssignConversationInput,
  ): Promise<ConversationDetail> {
    return this.inbox.assign(tenant.dealershipId, id, body.assignedUserId);
  }

  @Post(':id/messages')
  @RequirePermissions('conversations:manage')
  @Audited('conversation.reply', 'Conversation')
  reply(
    @CurrentTenant() tenant: TenantContext,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(staffReplySchema)) body: StaffReplyInput,
  ): Promise<ConversationDetail> {
    return this.inbox.reply(tenant.dealershipId, id, body.content, principal);
  }

  @Post(':id/hand-back')
  @HttpCode(200)
  @RequirePermissions('conversations:manage')
  @Audited('conversation.hand_back', 'Conversation')
  handBack(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
  ): Promise<ConversationDetail> {
    return this.inbox.handBack(tenant.dealershipId, id);
  }

  @Post(':id/close')
  @HttpCode(200)
  @RequirePermissions('conversations:manage')
  @Audited('conversation.close', 'Conversation')
  close(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
  ): Promise<ConversationDetail> {
    return this.inbox.close(tenant.dealershipId, id);
  }
}
