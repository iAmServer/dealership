import { Module } from '@nestjs/common';
import { ClosingController } from './closing.controller.js';
import { ClosingService } from './closing.service.js';

/** Settings → Closing and the lead's agreed deal (Stage 5.3). */
@Module({
  controllers: [ClosingController],
  providers: [ClosingService],
  exports: [ClosingService],
})
export class ClosingModule {}
