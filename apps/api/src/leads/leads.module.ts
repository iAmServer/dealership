import { Module } from '@nestjs/common';
import { LeadActivitiesService } from './lead-activities.service.js';
import { LeadWorkflowService } from './lead-workflow.service.js';
import { LeadsController } from './leads.controller.js';
import { LeadsService } from './leads.service.js';

@Module({
  controllers: [LeadsController],
  providers: [LeadsService, LeadWorkflowService, LeadActivitiesService],
  exports: [LeadWorkflowService],
})
export class LeadsModule {}
