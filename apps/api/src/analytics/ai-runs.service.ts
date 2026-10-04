import { Injectable } from '@nestjs/common';
import type { Prisma } from '@dealership/database';
import type { AgentName, AIRunDetail, AIRunListItem, Page } from '@dealership/types';
import { notFound } from '../common/not-found.js';
import { skipTake, toPage } from '../common/pagination.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { AIRunListParams } from './analytics.schemas.js';

const LIST_INCLUDE = { _count: { select: { toolCalls: true } } } satisfies Prisma.AIRunInclude;
type Row = Prisma.AIRunGetPayload<{ include: typeof LIST_INCLUDE }>;

const toListItem = (row: Row): AIRunListItem => ({
  id: row.id,
  agent: row.agent as AgentName,
  model: row.model,
  promptVersion: row.promptVersion ?? undefined,
  status: row.status,
  conversationId: row.conversationId ?? undefined,
  startedAt: row.startedAt.toISOString(),
  latencyMs: row.latencyMs ?? undefined,
  totalTokens: row.totalTokens ?? undefined,
  toolCallCount: row._count.toolCalls,
  errorMessage: row.errorMessage ?? undefined,
});

/** AI Activity (SPEC §31): runs with their events and tool calls, as recorded. */
@Injectable()
export class AIRunsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(dealershipId: string, query: AIRunListParams): Promise<Page<AIRunListItem>> {
    const where: Prisma.AIRunWhereInput = {
      dealershipId,
      status: query.status,
      agent: query.agent,
      conversationId: query.conversationId,
    };
    const [rows, total] = await Promise.all([
      this.prisma.aIRun.findMany({
        where,
        include: LIST_INCLUDE,
        orderBy: [{ startedAt: 'desc' }, { id: 'asc' }],
        ...skipTake(query),
      }),
      this.prisma.aIRun.count({ where }),
    ]);
    return toPage(rows.map(toListItem), total, query);
  }

  async get(dealershipId: string, id: string): Promise<AIRunDetail> {
    const row = await this.prisma.aIRun.findFirst({
      where: { id, dealershipId },
      include: {
        ...LIST_INCLUDE,
        events: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
        toolCalls: { orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
      },
    });
    if (!row) throw notFound('AI run');
    return {
      ...toListItem(row),
      promptTokens: row.promptTokens ?? undefined,
      completionTokens: row.completionTokens ?? undefined,
      events: row.events.map((e) => ({
        id: e.id,
        type: e.type,
        payload: e.payload ?? undefined,
        createdAt: e.createdAt.toISOString(),
      })),
      toolCalls: row.toolCalls.map((c) => ({
        id: c.id,
        tool: c.tool,
        status: c.status,
        durationMs: c.durationMs,
        arguments: c.arguments,
        result: c.result ?? undefined,
        errorMessage: c.errorMessage ?? undefined,
        createdAt: c.createdAt.toISOString(),
      })),
    };
  }
}
