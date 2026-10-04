import { Module } from '@nestjs/common';
import { FollowUpsModule } from '../follow-ups/follow-ups.module.js';
import { AppointmentsController } from './appointments.controller.js';
import { AppointmentsService } from './appointments.service.js';
import { BookingService } from './booking.service.js';

@Module({
  imports: [FollowUpsModule],
  controllers: [AppointmentsController],
  providers: [AppointmentsService, BookingService],
  exports: [BookingService],
})
export class AppointmentsModule {}
