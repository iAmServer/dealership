import { Body, Controller, Get, Patch, Post } from '@nestjs/common';
import type { ChatWidgetSettings } from '@dealership/types';
import { Audited } from '../audit/audited.decorator.js';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import { updateChatWidgetSchema, type UpdateChatWidgetInput } from './chat.schemas.js';
import { ChatWidgetService } from './chat-widget.service.js';

@Controller('chat/widget')
export class ChatWidgetController {
  constructor(private readonly widgets: ChatWidgetService) {}

  @Get()
  @RequirePermissions('dealership:manage')
  get(@CurrentTenant() tenant: TenantContext): Promise<ChatWidgetSettings> {
    return this.widgets.get(tenant.dealershipId);
  }

  @Patch()
  @RequirePermissions('dealership:manage')
  @Audited('chat_widget.updated', 'ChatWidget')
  update(
    @CurrentTenant() tenant: TenantContext,
    @Body(new ZodValidationPipe(updateChatWidgetSchema)) body: UpdateChatWidgetInput,
  ): Promise<ChatWidgetSettings> {
    return this.widgets.update(tenant.dealershipId, body);
  }

  @Post('rotate')
  @RequirePermissions('dealership:manage')
  @Audited('chat_widget.key_rotated', 'ChatWidget')
  rotate(@CurrentTenant() tenant: TenantContext): Promise<ChatWidgetSettings> {
    return this.widgets.rotate(tenant.dealershipId);
  }
}
