import { Injectable, NotFoundException } from '@nestjs/common';
import type { DealershipSummary } from '@dealership/types';
import { apiError } from '../common/api-error.js';
import { PrismaService } from '../prisma/prisma.service.js';

@Injectable()
export class DealershipsService {
  constructor(private readonly prisma: PrismaService) {}

  async get(dealershipId: string): Promise<DealershipSummary> {
    const dealership = await this.prisma.dealership.findUnique({
      where: { id: dealershipId },
      omit: { createdAt: true, updatedAt: true },
    });
    if (!dealership) throw new NotFoundException(apiError('NOT_FOUND', 'Dealership not found'));
    return dealership;
  }
}
