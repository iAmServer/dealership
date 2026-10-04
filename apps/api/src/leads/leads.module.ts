import { Module } from '@nestjs/common';
import { FollowUpsModule } from '../follow-ups/follow-ups.module.js';
import { LeadActivitiesService } from './lead-activities.service.js';
import { LeadWorkflowService } from './lead-workflow.service.js';
import { LeadsController } from './leads.controller.js';
import { LeadsService } from './leads.service.js';

@Module({
  imports: [FollowUpsModule],
  controllers: [LeadsController],
  providers: [LeadsService, LeadWorkflowService, LeadActivitiesService],
  exports: [LeadWorkflowService],
})
export class LeadsModule {}
