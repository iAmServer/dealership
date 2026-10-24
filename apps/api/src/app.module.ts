import { ChatModule } from './chat/chat.module.js';
import { VoiceModule } from './voice/voice.module.js';
import { ConversationsModule } from './conversations/conversations.module.js';
import { AIModule } from './ai/ai.module.js';
import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { AppointmentsModule } from './appointments/appointments.module.js';
import { AuditInterceptor } from './audit/audit.interceptor.js';
import { AuditModule } from './audit/audit.module.js';
import { AuthModule } from './auth/auth.module.js';
import { PayloadTooLargeFilter } from './common/payload-too-large.filter.js';
import { ProviderErrorFilter } from './common/provider-error.filter.js';
import { JwtAuthGuard } from './auth/jwt-auth.guard.js';
import { PermissionsGuard } from './auth/permissions.guard.js';
import { ConfigModule } from './config/config.module.js';
import { CustomersModule } from './customers/customers.module.js';
import { DealershipsModule } from './dealerships/dealerships.module.js';
import { HealthController } from './health/health.controller.js';
import { IntegrationsModule } from './integrations/integrations.module.js';
import { InventoryModule } from './inventory/inventory.module.js';
import { KnowledgeModule } from './knowledge/knowledge.module.js';
import { FollowUpsModule } from './follow-ups/follow-ups.module.js';
import { LeadsModule } from './leads/leads.module.js';
import { LearningModule } from './learning/learning.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { AnalyticsModule } from './analytics/analytics.module.js';
import { ClosingModule } from './closing/closing.module.js';
import { EscalationModule } from './escalation/escalation.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';
import { PrismaModule } from './prisma/prisma.module.js';
import { SchedulingModule } from './scheduling/scheduling.module.js';
import { ServiceModule } from './service/service.module.js';
import { TenantGuard } from './tenancy/tenant.guard.js';
import { UsersModule } from './users/users.module.js';
import { VehiclesModule } from './vehicles/vehicles.module.js';

@Module({
  imports: [
    ConfigModule,
    PrismaModule,
    RealtimeModule,
    AuditModule,
    SchedulingModule,
    IntegrationsModule,
    AuthModule,
    DealershipsModule,
    UsersModule,
    VehiclesModule,
    InventoryModule,
    CustomersModule,
    LeadsModule,
    LearningModule,
    AppointmentsModule,
    ServiceModule,
    KnowledgeModule,
    AIModule,
    ChatModule,
    VoiceModule,
    ConversationsModule,
    AnalyticsModule,
    EscalationModule,
    ClosingModule,
    NotificationsModule,
    FollowUpsModule,
  ],
  controllers: [HealthController],
  // Global guards run in this order: authenticate, authorize, then resolve the tenant.
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_GUARD, useClass: TenantGuard },
    { provide: APP_FILTER, useClass: ProviderErrorFilter },
    { provide: APP_FILTER, useClass: PayloadTooLargeFilter },
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
  ],
})
export class AppModule {}
