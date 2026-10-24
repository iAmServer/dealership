import { Module } from '@nestjs/common';
import { AIRunsService } from './ai-runs.service.js';
import { AnalyticsController } from './analytics.controller.js';
import { AnalyticsService } from './analytics.service.js';

/** Dashboard metrics and AI Activity (Stage 8.3). Daily rows come from the `analytics` queue. */
@Module({
  controllers: [AnalyticsController],
  providers: [AnalyticsService, AIRunsService],
  exports: [AIRunsService],
})
export class AnalyticsModule {}
