import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ToolUnavailableError, type DealershipProfile, type ToolServices } from '@dealership/ai';
import { resolveDealRules } from '@dealership/config';
import type {
  InventoryFilters,
  RetrievedDocument,
  ToolContext,
  VectorSearchOptions,
} from '@dealership/types';
import { DealershipsService } from '../dealerships/dealerships.service.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { KnowledgeService } from '../knowledge/knowledge.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AppointmentToolsService } from './appointment-tools.service.js';
import { ClosingToolsService } from './closing-tools.service.js';
import { SalesToolsService } from './sales-tools.service.js';
import { ServiceToolsService } from './service-tools.service.js';
import { SchedulingService } from '../scheduling/scheduling.service.js';

/**
 * The API's implementation of the AI tools' port (ADR-0005): tools reach data
 * only through these Nest services, always scoped to `context.dealershipId`,
 * which the runtime sets (never the model).
 */
@Injectable()
export class ApiToolServices implements ToolServices {
  readonly dealership = {
    getProfile: (context: ToolContext) => this.profile(context.dealershipId),
  };

  readonly knowledge = {
    search: (
      context: ToolContext,
      query: string,
      options?: Pick<VectorSearchOptions, 'topK' | 'documentTypes'>,
    ) => this.searchKnowledge(context.dealershipId, query, options),
  };

  readonly inventory = {
    search: (context: ToolContext, filters: InventoryFilters) =>
      this.inventoryService.search(context.dealershipId, filters),
    get: (context: ToolContext, vehicleId: string) =>
      this.inventoryService.get(context.dealershipId, vehicleId),
    compare: async (context: ToolContext, vehicleIds: string[]) => {
      try {
        return await this.inventoryService.compare(context.dealershipId, vehicleIds);
      } catch (error) {
        // Missing or another dealership's vehicle: the tool reports VEHICLE_NOT_FOUND.
        if (error instanceof NotFoundException) return null;
        throw error;
      }
    },
    // The local row's floor, whichever provider serves the vehicle: a DMS sync never sets it.
    floorPrice: async (context: ToolContext, vin: string) => {
      const row = await this.prisma.vehicle.findFirst({
        where: { dealershipId: context.dealershipId, vin },
        select: { floorPrice: true },
      });
      return row?.floorPrice == null ? null : Number(row.floorPrice);
    },
  };

  readonly deals: ToolServices['deals'] = {
    rules: async ({ dealershipId }) => {
      const [dealership, row] = await Promise.all([
        this.dealerships.get(dealershipId),
        this.prisma.dealRules.findUnique({ where: { dealershipId } }),
      ]);
      return resolveDealRules(dealership, row?.rules);
    },
  };

  readonly customers: ToolServices['customers'] = {
    identify: (context, contact) => this.sales.identify(context, contact),
  };

  readonly leads: ToolServices['leads'] = {
    capture: (context, input) => this.sales.capture(context, input),
    update: (context, input) => this.sales.update(context, input),
  };

  readonly appointments: ToolServices['appointments'] = {
    availability: (context, search) => this.appointmentTools.availability(context, search),
    book: (context, request) => this.appointmentTools.book(context, request),
  };

  readonly closing: ToolServices['closing'] = {
    options: (context) => this.closingTools.options(context),
    recordDeal: (context, deal) => this.closingTools.recordDeal(context, deal),
    requestCreditCheck: (context, channel) =>
      this.closingTools.requestCreditCheck(context, channel),
    confirmCreditConsent: (context) => this.closingTools.confirmCreditConsent(context),
  };

  readonly service: ToolServices['service'] = {
    history: (context) => this.serviceTools.serviceHistory(context),
    createRequest: (context, input) => this.serviceTools.createRequest(context, input),
  };

  constructor(
    private readonly dealerships: DealershipsService,
    private readonly scheduling: SchedulingService,
    private readonly knowledgeService: KnowledgeService,
    private readonly inventoryService: InventoryService,
    private readonly sales: SalesToolsService,
    private readonly appointmentTools: AppointmentToolsService,
    private readonly serviceTools: ServiceToolsService,
    private readonly closingTools: ClosingToolsService,
    private readonly prisma: PrismaService,
  ) {}

  private async profile(dealershipId: string): Promise<DealershipProfile> {
    const [dealership, settings] = await Promise.all([
      this.dealerships.get(dealershipId),
      this.scheduling.settings(dealershipId),
    ]);
    const address = [
      dealership.addressLine,
      dealership.city,
      dealership.province,
      dealership.postalCode,
    ]
      .filter(Boolean)
      .join(', ');
    return {
      name: dealership.name,
      phone: dealership.phone ?? undefined,
      email: dealership.email ?? undefined,
      website: dealership.website ?? undefined,
      address: address || undefined,
      timeZone: dealership.timeZone,
      hours: settings.hours,
    };
  }

  private async searchKnowledge(
    dealershipId: string,
    query: string,
    options?: Pick<VectorSearchOptions, 'topK' | 'documentTypes'>,
  ): Promise<RetrievedDocument[]> {
    try {
      return (await this.knowledgeService.search(dealershipId, { query, ...options })).results;
    } catch (error) {
      if (error instanceof ServiceUnavailableException)
        throw new ToolUnavailableError('Knowledge search is unavailable');
      throw error;
    }
  }
}
