import { Module } from '@nestjs/common';
import { createAIRunRecorder } from '@dealership/database';
import { PrismaService } from '../prisma/prisma.service.js';
import { AISettingsController } from './ai-settings.controller.js';
import { AISettingsService } from './ai-settings.service.js';
import { AI_RUN_RECORDER } from './ai.tokens.js';

/** AI runtime pieces shared by the agents (Phase 4+): model settings and run recording. */
@Module({
  controllers: [AISettingsController],
  providers: [
    AISettingsService,
    {
      provide: AI_RUN_RECORDER,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) => createAIRunRecorder(prisma),
    },
  ],
  exports: [AISettingsService, AI_RUN_RECORDER],
})
export class AIModule {}
