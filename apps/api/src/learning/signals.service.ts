import { Injectable } from '@nestjs/common';
import type { Prisma } from '@dealership/database';
import type { AuthPrincipal, LearningSignalItem, Page } from '@dealership/types';
import { notFound } from '../common/not-found.js';
import { skipTake, toPage } from '../common/pagination.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { SignalListParams, SignalReviewInput } from './learning.schemas.js';
import { toSignal } from './learning-mapping.js';

/** Learning signals for review (Stage 13.1). Only a SUPER_ADMIN reaches this service. */
@Injectable()
export class SignalsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(dealershipId: string, query: SignalListParams): Promise<Page<LearningSignalItem>> {
    const where: Prisma.LearningSignalWhereInput = {
      dealershipId,
      status: query.status,
      category: query.category,
      sourceType: query.sourceType,
      conversationId: query.conversationId,
      observedAt: {
        ...(query.from && { gte: new Date(query.from) }),
        ...(query.to && { lt: new Date(query.to) }),
      },
    };
    const [rows, total] = await Promise.all([
      this.prisma.learningSignal.findMany({
        where,
        orderBy: [{ observedAt: 'desc' }, { id: 'asc' }],
        ...skipTake(query),
      }),
      this.prisma.learningSignal.count({ where }),
    ]);
    return toPage(rows.map(toSignal), total, query);
  }

  async review(
    dealershipId: string,
    id: string,
    principal: AuthPrincipal,
    input: SignalReviewInput,
  ): Promise<LearningSignalItem> {
    const { count } = await this.prisma.learningSignal.updateMany({
      where: { id, dealershipId },
      data: {
        status: input.status,
        reviewNote: input.note ?? null,
        reviewedById: principal.userId,
        reviewedAt: new Date(),
      },
    });
    if (!count) throw notFound('Learning signal');
    return toSignal(
      await this.prisma.learningSignal.findFirstOrThrow({ where: { id, dealershipId } }),
    );
  }
}
