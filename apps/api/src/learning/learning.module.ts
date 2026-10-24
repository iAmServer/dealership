import { Module } from '@nestjs/common';
import { AnalyticsModule } from '../analytics/analytics.module.js';
import { FeedbackService } from './feedback.service.js';
import { LearningController } from './learning.controller.js';
import { SignalsService } from './signals.service.js';
import { TraceService } from './trace.service.js';

/**
 * Learning signals (Stage 13.1, ADR-0012): staff feedback, reply traces and signal review.
 * Outcomes and signals are written by the worker's `learning-signals` queue.
 */
@Module({
  imports: [AnalyticsModule],
  controllers: [LearningController],
  providers: [FeedbackService, TraceService, SignalsService],
})
export class LearningModule {}
