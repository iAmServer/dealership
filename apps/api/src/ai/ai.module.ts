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
import { aiConfigFromEnv, type ApiEnv } from '@dealership/config/node';
import type { AIModelSettings } from '@dealership/types';
import type { BaseCheckpointSaver } from '@langchain/langgraph';
import { API_ENV } from '../config/api-env.js';
import { createAIRunRecorder, createToolCallRecorder } from '@dealership/database';
import { ClosingModule } from '../closing/closing.module.js';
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
import {
  AI_CONFIG,
  AI_RUN_RECORDER,
  CHAT_MODEL_FACTORY,
  CHECKPOINTER,
  MODEL_BREAKER,
  ORCHESTRATOR,
  TOOL_EXECUTOR,
} from './ai.tokens.js';
import { AppointmentToolsService } from './appointment-tools.service.js';
import { ClosingToolsService } from './closing-tools.service.js';
import { SalesToolsService } from './sales-tools.service.js';
import { ServiceToolsService } from './service-tools.service.js';
import { ApiToolServices } from './tool-services.js';

/** AI runtime shared by the agents: models (from the environment), tools, run recording, checkpoints and the orchestrator. */
@Module({
  imports: [
    ClosingModule,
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
  providers: [
    {
      provide: AI_CONFIG,
      inject: [API_ENV],
      useFactory: (env: ApiEnv) => {
        const config = aiConfigFromEnv(env);
        if (!config.apiKey && env.NODE_ENV === 'production')
          new Logger('AI').warn('GROQ_API_KEY is not set; conversations go to staff');
        return config;
      },
    },
    {
      provide: AI_RUN_RECORDER,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) => createAIRunRecorder(prisma),
    },
    SalesToolsService,
    AppointmentToolsService,
    ServiceToolsService,
    ClosingToolsService,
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
      useValue: (model: AIModelSettings, apiKey?: string) => createChatModel(model, apiKey),
    },
    { provide: MODEL_BREAKER, useFactory: () => new ModelCircuitBreaker() },
  ],
  exports: [
    AI_CONFIG,
    AI_RUN_RECORDER,
    TOOL_EXECUTOR,
    ORCHESTRATOR,
    CHECKPOINTER,
    CHAT_MODEL_FACTORY,
    MODEL_BREAKER,
  ],
})
export class AIModule {}
