import { Logger, Module } from '@nestjs/common';
import {
  buildOrchestrator,
  ALL_TOOLS,
  createChatModel,
  ModelCircuitBreaker,
  createCheckpointer,
  ToolExecutor,
  ToolUnavailableError,
} from '@dealership/ai';
import { DealershipProviderError } from '@dealership/integrations';
import { secretBoxFromEnv, type ApiEnv } from '@dealership/config/node';
import type { AIModelSettings } from '@dealership/types';
import type { AIProviderKeys } from '@dealership/ai';
import type { BaseCheckpointSaver } from '@langchain/langgraph';
import { API_ENV } from '../config/api-env.js';
import { createAIRunRecorder, createToolCallRecorder } from '@dealership/database';
import { DealershipsModule } from '../dealerships/dealerships.module.js';
import { FollowUpsModule } from '../follow-ups/follow-ups.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { AppointmentsModule } from '../appointments/appointments.module.js';
import { CustomersModule } from '../customers/customers.module.js';
import { InventoryModule } from '../inventory/inventory.module.js';
import { LeadsModule } from '../leads/leads.module.js';
import { KnowledgeModule } from '../knowledge/knowledge.module.js';
import { SchedulingModule } from '../scheduling/scheduling.module.js';
import { ServiceModule } from '../service/service.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { checkAIKey } from './ai-key-check.js';
import { AIKeysController } from './ai-keys.controller.js';
import { AIKeysService } from './ai-keys.service.js';
import { AISettingsController } from './ai-settings.controller.js';
import { AISettingsService } from './ai-settings.service.js';
import {
  AI_KEY_VERIFIER,
  AI_RUN_RECORDER,
  CHAT_MODEL_FACTORY,
  CHECKPOINTER,
  MODEL_BREAKER,
  ORCHESTRATOR,
  SECRET_BOX,
  TOOL_EXECUTOR,
} from './ai.tokens.js';
import { AppointmentToolsService } from './appointment-tools.service.js';
import { SalesToolsService } from './sales-tools.service.js';
import { ServiceToolsService } from './service-tools.service.js';
import { ApiToolServices } from './tool-services.js';

/** AI runtime shared by the agents: model settings, tools, run recording, checkpoints and the orchestrator. */
@Module({
  imports: [
    DealershipsModule,
    FollowUpsModule,
    NotificationsModule,
    SchedulingModule,
    KnowledgeModule,
    InventoryModule,
    CustomersModule,
    LeadsModule,
    AppointmentsModule,
    ServiceModule,
  ],
  controllers: [AISettingsController, AIKeysController],
  providers: [
    AISettingsService,
    AIKeysService,
    {
      provide: SECRET_BOX,
      inject: [API_ENV],
      useFactory: (env: ApiEnv) => {
        const box = secretBoxFromEnv(env);
        if (box) return box;
        if (env.NODE_ENV === 'production')
          new Logger('Secrets').warn('SECRETS_MASTER_KEYS is not set; dealership API keys are off');
        return null;
      },
    },
    { provide: AI_KEY_VERIFIER, useValue: checkAIKey },
    {
      provide: AI_RUN_RECORDER,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) => createAIRunRecorder(prisma),
    },
    SalesToolsService,
    AppointmentToolsService,
    ServiceToolsService,
    ApiToolServices,
    {
      provide: TOOL_EXECUTOR,
      inject: [ApiToolServices, PrismaService],
      useFactory: (services: ApiToolServices, prisma: PrismaService) => {
        const logger = new Logger('ToolExecutor');
        return new ToolExecutor(ALL_TOOLS, {
          services,
          recorder: createToolCallRecorder(prisma),
          onError: (tool, error) => logger.error(`Tool ${tool} failed`, error as Error),
          // The dealership's CRM or DMS is down: say so and hand off, never answer without it.
          mapError: (error) =>
            error instanceof DealershipProviderError &&
            (error.code === 'UNAVAILABLE' || error.code === 'NOT_IMPLEMENTED')
              ? new ToolUnavailableError(error.message, { handoff: true })
              : undefined,
        });
      },
    },
    {
      provide: CHECKPOINTER,
      inject: [API_ENV],
      useFactory: (env: ApiEnv) => createCheckpointer(env.DATABASE_URL),
    },
    {
      provide: ORCHESTRATOR,
      inject: [CHECKPOINTER],
      useFactory: (checkpointer: BaseCheckpointSaver) => buildOrchestrator(checkpointer),
    },
    {
      provide: CHAT_MODEL_FACTORY,
      useValue: (model: AIModelSettings, keys: AIProviderKeys) => createChatModel(model, keys),
    },
    { provide: MODEL_BREAKER, useFactory: () => new ModelCircuitBreaker() },
  ],
  exports: [
    AISettingsService,
    AIKeysService,
    AI_RUN_RECORDER,
    TOOL_EXECUTOR,
    ORCHESTRATOR,
    CHECKPOINTER,
    CHAT_MODEL_FACTORY,
    MODEL_BREAKER,
  ],
})
export class AIModule {}
