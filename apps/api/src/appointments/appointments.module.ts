import { Module } from '@nestjs/common';
import { AppointmentsController } from './appointments.controller.js';
import { AppointmentsService } from './appointments.service.js';
import { BookingService } from './booking.service.js';

@Module({ controllers: [AppointmentsController], providers: [AppointmentsService, BookingService] })
export class AppointmentsModule {}
