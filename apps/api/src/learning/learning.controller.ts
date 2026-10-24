import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Put, Query } from '@nestjs/common';
import type {
  AuthPrincipal,
  LearningSignalItem,
  MessageFeedback,
  MessageTrace,
  Page,
} from '@dealership/types';
import { Audited } from '../audit/audited.decorator.js';
import { CurrentPrincipal } from '../auth/current-principal.decorator.js';
import { RequirePermissions } from '../auth/permissions.decorator.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { CurrentTenant } from '../tenancy/current-tenant.decorator.js';
import type { TenantContext } from '../tenancy/tenant-context.js';
import { FeedbackService } from './feedback.service.js';
import {
  feedbackSchema,
  signalListSchema,
  signalReviewSchema,
  type FeedbackInput,
  type SignalListParams,
  type SignalReviewInput,
} from './learning.schemas.js';
import { SignalsService } from './signals.service.js';
import { TraceService } from './trace.service.js';

/** Feedback on replies, reply traces and learning-signal review (Stage 13.1, ADR-0012). */
@Controller()
export class LearningController {
  constructor(
    private readonly feedback: FeedbackService,
    private readonly traces: TraceService,
    private readonly signals: SignalsService,
  ) {}

  @Get('conversations/:id/feedback')
  @RequirePermissions('conversations:read')
  myFeedback(
    @CurrentTenant() tenant: TenantContext,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('id') id: string,
  ): Promise<Record<string, MessageFeedback>> {
    return this.feedback.mine(tenant.dealershipId, id, principal);
  }

  @Put('conversations/:id/messages/:messageId/feedback')
  @RequirePermissions('conversations:read')
  @Audited('message_feedback.save', 'Message')
  saveFeedback(
    @CurrentTenant() tenant: TenantContext,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('id') id: string,
    @Param('messageId') messageId: string,
    @Body(new ZodValidationPipe(feedbackSchema)) body: FeedbackInput,
  ): Promise<MessageFeedback> {
    return this.feedback.save(tenant.dealershipId, id, messageId, principal, body);
  }

  @Delete('conversations/:id/messages/:messageId/feedback')
  @HttpCode(204)
  @RequirePermissions('conversations:read')
  @Audited('message_feedback.delete', 'Message')
  removeFeedback(
    @CurrentTenant() tenant: TenantContext,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('id') id: string,
    @Param('messageId') messageId: string,
  ): Promise<void> {
    return this.feedback.remove(tenant.dealershipId, id, messageId, principal);
  }

  @Get('conversations/:id/messages/:messageId/trace')
  @RequirePermissions('analytics:read')
  trace(
    @CurrentTenant() tenant: TenantContext,
    @Param('id') id: string,
    @Param('messageId') messageId: string,
  ): Promise<MessageTrace> {
    return this.traces.trace(tenant.dealershipId, id, messageId);
  }

  @Get('learning/signals')
  @RequirePermissions('learning:review')
  listSignals(
    @CurrentTenant() tenant: TenantContext,
    @Query(new ZodValidationPipe(signalListSchema)) query: SignalListParams,
  ): Promise<Page<LearningSignalItem>> {
    return this.signals.list(tenant.dealershipId, query);
  }

  @Patch('learning/signals/:id')
  @RequirePermissions('learning:review')
  @Audited('learning_signal.review', 'LearningSignal')
  reviewSignal(
    @CurrentTenant() tenant: TenantContext,
    @CurrentPrincipal() principal: AuthPrincipal,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(signalReviewSchema)) body: SignalReviewInput,
  ): Promise<LearningSignalItem> {
    return this.signals.review(tenant.dealershipId, id, principal, body);
  }
}
