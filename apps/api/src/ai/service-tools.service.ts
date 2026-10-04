import { Injectable } from '@nestjs/common';
import type {
  CapturedServiceRequest,
  ServiceHistoryEntry,
  ServiceRequestCapture,
} from '@dealership/ai';
import type { ToolContext } from '@dealership/types';
import { PrismaService } from '../prisma/prisma.service.js';
import { ServiceHistoryService } from '../service/service-history.service.js';
import { ServiceRequestsService } from '../service/service-requests.service.js';
import { SalesToolsService } from './sales-tools.service.js';

/** The service agent's actions (Stage 6.2), always for the conversation's dealership. */
@Injectable()
export class ServiceToolsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly requests: ServiceRequestsService,
    private readonly history: ServiceHistoryService,
    private readonly sales: SalesToolsService,
  ) {}

  /** The tool checks verification first; this only reads the conversation customer's own vehicles. */
  async serviceHistory(context: ToolContext): Promise<ServiceHistoryEntry[]> {
    const customerId = await this.sales.ownCustomer(context.dealershipId, context.customerId);
    if (!customerId) return [];
    const [records, vehicles] = await Promise.all([
      this.history.history(context.dealershipId, { customerId }),
      this.prisma.customerVehicle.findMany({
        where: { dealershipId: context.dealershipId, customerId },
        select: { id: true, year: true, make: true, model: true },
      }),
    ]);
    const label = new Map(vehicles.map((v) => [v.id, `${v.year} ${v.make} ${v.model}`]));
    return records.map((record) => ({
      serviceDate: record.serviceDate.slice(0, 10),
      vehicle: label.get(record.vehicleId) ?? '',
      mileageKm: record.mileage,
      description: record.description,
      workPerformed: record.workPerformed,
    }));
  }

  /** Creates the conversation's service request, or updates its open one. */
  async createRequest(
    context: ToolContext,
    { firstName, lastName, email, phone, description, category, ...intake }: ServiceRequestCapture,
  ): Promise<CapturedServiceRequest> {
    const { dealershipId } = context;
    const customerId = await this.sales.resolveCustomer(context, {
      firstName,
      lastName,
      email,
      phone,
    });
    const symptoms = { ...intake };
    const open = await this.openRequest(context, customerId);
    if (open) {
      await this.prisma.serviceRequest.updateMany({
        where: { id: open.id, dealershipId },
        data: { description, category, symptoms },
      });
      return { serviceRequestId: open.id, customerId, status: open.status, created: false };
    }
    const request = await this.requests.create(
      dealershipId,
      {
        customerId,
        customerVehicleId: await this.matchVehicle(dealershipId, customerId, intake.vehicle),
        description,
        category,
        symptoms,
      },
      context.conversationId,
    );
    return { serviceRequestId: request.id, customerId, status: request.status, created: true };
  }

  private openRequest(context: ToolContext, customerId: string) {
    const links = [
      ...(context.serviceRequestId ? [{ id: context.serviceRequestId }] : []),
      ...(context.conversationId ? [{ conversationId: context.conversationId }] : []),
    ];
    if (!links.length) return null;
    return this.prisma.serviceRequest.findFirst({
      where: { dealershipId: context.dealershipId, customerId, status: 'OPEN', OR: links },
      orderBy: { createdAt: 'desc' },
    });
  }

  /** The customer's vehicle on file matching what they described, when exactly one does. */
  private async matchVehicle(
    dealershipId: string,
    customerId: string,
    vehicle: ServiceRequestCapture['vehicle'],
  ): Promise<string | undefined> {
    if (!vehicle?.model) return undefined;
    const matches = await this.prisma.customerVehicle.findMany({
      where: {
        dealershipId,
        customerId,
        model: { equals: vehicle.model, mode: 'insensitive' },
        ...(vehicle.make && { make: { equals: vehicle.make, mode: 'insensitive' } }),
        ...(vehicle.year && { year: vehicle.year }),
      },
      select: { id: true },
    });
    return matches.length === 1 ? matches[0]!.id : undefined;
  }
}
