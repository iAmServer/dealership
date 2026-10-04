import { Module } from '@nestjs/common';
import { ServiceHistoryService } from './service-history.service.js';
import { ServiceHistoryController, ServiceRequestsController } from './service.controller.js';
import { ServiceRequestsService } from './service-requests.service.js';

@Module({
  controllers: [ServiceRequestsController, ServiceHistoryController],
  providers: [ServiceRequestsService, ServiceHistoryService],
  exports: [ServiceRequestsService, ServiceHistoryService],
})
export class ServiceModule {}
