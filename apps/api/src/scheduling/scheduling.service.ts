import { Injectable } from '@nestjs/common';
import type { ScheduleRules } from '@dealership/integrations';
import type { AppointmentType, Department, SchedulingSettings } from '@dealership/types';
import { notFound } from '../common/not-found.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { toMinutes, toScheduleRules, toSettings } from './scheduling-mapping.js';
import type { UpdateSchedulingInput } from './scheduling.schemas.js';

@Injectable()
export class SchedulingService {
  constructor(private readonly prisma: PrismaService) {}

  async rules(dealershipId: string): Promise<ScheduleRules> {
    return (await this.load(dealershipId)).rules;
  }

  async settings(dealershipId: string): Promise<SchedulingSettings> {
    const { rules, isDefault } = await this.load(dealershipId);
    return toSettings(rules, isDefault);
  }

  /** Replaces all of a dealership's scheduling settings at once. */
  async update(dealershipId: string, input: UpdateSchedulingInput): Promise<SchedulingSettings> {
    const hours = (
      Object.entries(input.hours) as [Department, UpdateSchedulingInput['hours']['SALES']][]
    ).flatMap(([department, days]) =>
      days.map((day) => ({
        dealershipId,
        department,
        weekday: day.weekday,
        opensAtMinute: toMinutes(day.opensAt),
        closesAtMinute: toMinutes(day.closesAt),
      })),
    );
    const types = (
      Object.entries(input.appointmentTypes) as [
        AppointmentType,
        UpdateSchedulingInput['appointmentTypes']['SERVICE'],
      ][]
    ).map(([type, rules]) => ({ dealershipId, type, ...rules }));
    await this.prisma.$transaction([
      this.prisma.departmentHours.deleteMany({ where: { dealershipId } }),
      this.prisma.appointmentTypeSettings.deleteMany({ where: { dealershipId } }),
      this.prisma.departmentHours.createMany({ data: hours }),
      this.prisma.appointmentTypeSettings.createMany({ data: types }),
    ]);
    return this.settings(dealershipId);
  }

  private async load(dealershipId: string) {
    const dealership = await this.prisma.dealership.findUnique({
      where: { id: dealershipId },
      select: {
        timeZone: true,
        departmentHours: {
          select: { department: true, weekday: true, opensAtMinute: true, closesAtMinute: true },
        },
        appointmentTypeSettings: {
          select: { type: true, durationMinutes: true, capacity: true, stepMinutes: true },
        },
      },
    });
    if (!dealership) throw notFound('Dealership');
    const stored = { hours: dealership.departmentHours, types: dealership.appointmentTypeSettings };
    return {
      rules: toScheduleRules(stored, dealership.timeZone),
      isDefault: !stored.hours.length && !stored.types.length,
    };
  }
}
