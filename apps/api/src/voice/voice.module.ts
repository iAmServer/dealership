import { Module } from '@nestjs/common';
import type { ApiEnv } from '@dealership/config/node';
import { AIModule } from '../ai/ai.module.js';
import { ChatModule } from '../chat/chat.module.js';
import { API_ENV } from '../config/api-env.js';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { EscalationModule } from '../escalation/escalation.module.js';
import { LIVEKIT, liveKitRooms } from './livekit.js';
import { VoiceAgentGuard } from './voice-agent.guard.js';
import { VoiceAgentController, VoiceCallsController } from './voice-calls.controller.js';
import { VoiceCallsService } from './voice-calls.service.js';

/** Browser voice calls over LiveKit and the voice agent's internal API (Stage 12.2, ADR-0011). */
@Module({
  imports: [AIModule, ChatModule, ConversationsModule, EscalationModule],
  controllers: [VoiceCallsController, VoiceAgentController],
  providers: [
    VoiceCallsService,
    VoiceAgentGuard,
    { provide: LIVEKIT, inject: [API_ENV], useFactory: (env: ApiEnv) => liveKitRooms(env) },
  ],
  exports: [VoiceCallsService],
})
export class VoiceModule {}
