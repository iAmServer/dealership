import { Logger, Module } from '@nestjs/common';
import { COMMON_TOOLS, ToolExecutor } from '@dealership/ai';
import { createAIRunRecorder, createToolCallRecorder } from '@dealership/database';
import { DealershipsModule } from '../dealerships/dealerships.module.js';
import { KnowledgeModule } from '../knowledge/knowledge.module.js';
import { SchedulingModule } from '../scheduling/scheduling.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AISettingsController } from './ai-settings.controller.js';
import { AISettingsService } from './ai-settings.service.js';
import { AI_RUN_RECORDER, TOOL_EXECUTOR } from './ai.tokens.js';
import { ApiToolServices } from './tool-services.js';

/** AI runtime pieces shared by the agents (Phase 4+): model settings and run recording. */
@Module({
  imports: [DealershipsModule, SchedulingModule, KnowledgeModule],
  controllers: [AISettingsController],
  providers: [
    AISettingsService,
    {
      provide: AI_RUN_RECORDER,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) => createAIRunRecorder(prisma),
    },
    ApiToolServices,
    {
      provide: TOOL_EXECUTOR,
      inject: [ApiToolServices, PrismaService],
      useFactory: (services: ApiToolServices, prisma: PrismaService) => {
        const logger = new Logger('ToolExecutor');
        return new ToolExecutor(COMMON_TOOLS, {
          services,
          recorder: createToolCallRecorder(prisma),
          onError: (tool, error) => logger.error(`Tool ${tool} failed`, error as Error),
        });
      },
    },
  ],
  exports: [AISettingsService, AI_RUN_RECORDER, TOOL_EXECUTOR],
})
export class AIModule {}
