import { Module } from '@nestjs/common';
import { AIModule } from '../ai/ai.module.js';
import { ConversationTurnService } from './conversation-turn.service.js';
import { ConversationsController } from './conversations.controller.js';
import { ConversationsService } from './conversations.service.js';

@Module({
  imports: [AIModule],
  controllers: [ConversationsController],
  providers: [ConversationsService, ConversationTurnService],
  exports: [ConversationsService, ConversationTurnService],
})
export class ConversationsModule {}
