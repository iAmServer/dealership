import { Injectable, NotFoundException } from '@nestjs/common';
import type { AIRunDetail, MessageTrace } from '@dealership/types';
import { AIRunsService } from '../analytics/ai-runs.service.js';
import { notFound } from '../common/not-found.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { toFeedback, toOutcome, toSignal } from './learning-mapping.js';

type Chunk = { documentId?: string; chunkIndex?: number; score?: number };
type Passage = { title?: string; url?: string; score?: number };

/** What `searchKnowledge` returned during the run, with the chunk ids from its trace. */
function retrieved(
  run: AIRunDetail | undefined,
  traces: Map<string, unknown>,
): MessageTrace['retrieved'] {
  if (!run) return [];
  return run.toolCalls
    .filter((call) => call.tool === 'searchKnowledge')
    .flatMap((call) => {
      const query = (call.arguments as { query?: string } | undefined)?.query;
      const passages = Array.isArray(call.result) ? (call.result as Passage[]) : [];
      const chunks = (traces.get(call.id) as { chunks?: Chunk[] } | undefined)?.chunks ?? [];
      const rows = Math.max(passages.length, chunks.length);
      return Array.from({ length: rows }, (_unused, index) => ({
        query,
        title: passages[index]?.title,
        url: passages[index]?.url,
        score: passages[index]?.score ?? chunks[index]?.score,
        documentId: chunks[index]?.documentId,
        chunkIndex: chunks[index]?.chunkIndex,
      }));
    });
}

/**
 * Traces one assistant reply (Stage 13.1): the run that wrote it (prompt and model versions,
 * events, tool calls), the passages it retrieved, staff feedback, and the CRM outcomes and
 * learning signals recorded for it.
 */
@Injectable()
export class TraceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly runs: AIRunsService,
  ) {}

  async trace(
    dealershipId: string,
    conversationId: string,
    messageId: string,
  ): Promise<MessageTrace> {
    const message = await this.prisma.message.findFirst({
      where: { id: messageId, dealershipId, conversationId, role: 'ASSISTANT' },
    });
    if (!message) throw notFound('Message');
    const run = message.aiRunId
      ? await this.runs.get(dealershipId, message.aiRunId).catch((error: unknown) => {
          if (error instanceof NotFoundException) return undefined;
          throw error;
        })
      : undefined;
    const [traces, feedback, outcomes, signals] = await Promise.all([
      run
        ? this.prisma.toolCall.findMany({
            where: { dealershipId, aiRunId: run.id, tool: 'searchKnowledge' },
            select: { id: true, trace: true },
          })
        : [],
      this.prisma.messageFeedback.findMany({
        where: { dealershipId, messageId },
        orderBy: { updatedAt: 'desc' },
      }),
      this.prisma.conversationOutcome.findMany({
        where: { dealershipId, conversationId },
        orderBy: { occurredAt: 'asc' },
      }),
      this.prisma.learningSignal.findMany({
        where: {
          dealershipId,
          OR: [{ messageId }, ...(run ? [{ aiRunId: run.id }] : [])],
        },
        orderBy: { observedAt: 'asc' },
      }),
    ]);
    return {
      messageId,
      conversationId,
      content: message.content,
      createdAt: message.createdAt.toISOString(),
      run,
      retrieved: retrieved(run, new Map(traces.map((call) => [call.id, call.trace]))),
      feedback: feedback.map((row) => ({ ...toFeedback(row), userId: row.userId })),
      outcomes: outcomes.map(toOutcome),
      signals: signals.map(toSignal),
    };
  }
}
