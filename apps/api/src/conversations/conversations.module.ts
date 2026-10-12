import { Module } from '@nestjs/common';
import { AIModule } from '../ai/ai.module.js';
import { AuthModule } from '../auth/auth.module.js';
import { EscalationModule } from '../escalation/escalation.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { ConversationInboxService } from './conversation-inbox.service.js';
import { ConversationTurnService } from './conversation-turn.service.js';
import { ConversationsController } from './conversations.controller.js';
import { ConversationsService } from './conversations.service.js';
import { StaffGateway } from './staff.gateway.js';

@Module({
  imports: [AIModule, AuthModule, EscalationModule, InventoryModule],
  controllers: [ConversationsController],
  providers: [
    ConversationsService,
    ConversationTurnService,
    ConversationInboxService,
    StaffGateway,
  ],
  exports: [ConversationsService, ConversationTurnService],
})
export class ConversationsModule {}
