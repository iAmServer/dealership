import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { canTransitionServiceRequest } from '@dealership/config';
import type { Prisma } from '@dealership/database';
import type { Page, ServiceRequestListItem } from '@dealership/types';
import { apiError } from '../common/api-error.js';
import { notFound } from '../common/not-found.js';
import { skipTake, toPage } from '../common/pagination.js';
import { PERSON_REF, toPersonRef, toVehicleRef, VEHICLE_REF } from '../common/refs.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type {
  CreateServiceRequestInput,
  ServiceRequestListParams,
  UpdateServiceRequestInput,
} from './service-requests.schemas.js';

const INCLUDE = { customer: PERSON_REF, customerVehicle: VEHICLE_REF } as const;
type Row = Prisma.ServiceRequestGetPayload<{ include: typeof INCLUDE }>;

function toListItem(row: Row): ServiceRequestListItem {
  return {
    id: row.id,
    dealershipId: row.dealershipId,
    customerId: row.customerId,
    customerVehicleId: row.customerVehicleId ?? undefined,
    conversationId: row.conversationId ?? undefined,
    status: row.status,
    category: row.category ?? undefined,
    description: row.description,
    symptoms: (row.symptoms as Record<string, unknown> | null) ?? undefined,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    customer: toPersonRef(row.customer),
    vehicle: row.customerVehicle ? toVehicleRef(row.customerVehicle) : undefined,
  };
}

/**
 * Service requests are kept in the platform's own database: the provider
 * interface (SPEC §9) has no service-request operations.
 */
@Injectable()
export class ServiceRequestsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    dealershipId: string,
    query: ServiceRequestListParams,
  ): Promise<Page<ServiceRequestListItem>> {
    const where: Prisma.ServiceRequestWhereInput = {
      dealershipId,
      status: query.status,
      customerId: query.customerId,
    };
    const [rows, total] = await Promise.all([
      this.prisma.serviceRequest.findMany({
        where,
        include: INCLUDE,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        ...skipTake(query),
      }),
      this.prisma.serviceRequest.count({ where }),
    ]);
    return toPage(rows.map(toListItem), total, query);
  }

  async get(dealershipId: string, id: string): Promise<ServiceRequestListItem> {
    const row = await this.prisma.serviceRequest.findFirst({
      where: { id, dealershipId },
      include: INCLUDE,
    });
    if (!row) throw notFound('Service request');
    return toListItem(row);
  }

  /** `conversationId` links a request the AI assistant created to its conversation. */
  async create(
    dealershipId: string,
    input: CreateServiceRequestInput,
    conversationId?: string,
  ): Promise<ServiceRequestListItem> {
    const customer = await this.prisma.customer.count({
      where: { id: input.customerId, dealershipId },
    });
    if (!customer) throw notFound('Customer');
    if (input.customerVehicleId)
      await this.assertOwnedBy(dealershipId, input.customerVehicleId, input.customerId);
    const row = await this.prisma.serviceRequest.create({
      data: {
        ...input,
        symptoms: input.symptoms as Prisma.InputJsonValue | undefined,
        dealershipId,
        conversationId,
      },
      include: INCLUDE,
    });
    return toListItem(row);
  }

  async update(
    dealershipId: string,
    id: string,
    input: UpdateServiceRequestInput,
  ): Promise<ServiceRequestListItem> {
    const current = await this.get(dealershipId, id);
    if (
      input.status &&
      input.status !== current.status &&
      !canTransitionServiceRequest(current.status, input.status)
    ) {
      throw new ConflictException(
        apiError(
          'SERVICE_REQUEST_INVALID_TRANSITION',
          `A ${current.status} request can't become ${input.status}`,
        ),
      );
    }
    await this.prisma.serviceRequest.updateMany({ where: { id, dealershipId }, data: input });
    return this.get(dealershipId, id);
  }

  private async assertOwnedBy(
    dealershipId: string,
    customerVehicleId: string,
    customerId: string,
  ): Promise<void> {
    const owned = await this.prisma.customerVehicle.count({
      where: { id: customerVehicleId, customerId, dealershipId },
    });
    if (!owned) {
      throw new BadRequestException(
        apiError('VALIDATION_FAILED', "That vehicle isn't on this customer's file", [
          { path: 'customerVehicleId', message: 'Not owned by the customer' },
        ]),
      );
    }
  }
}
