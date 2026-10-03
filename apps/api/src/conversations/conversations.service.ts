import { Injectable } from '@nestjs/common';
import type { Prisma } from '@dealership/database';
import type { ConversationDetail, ConversationListItem, Locale, Page } from '@dealership/types';
import { skipTake, toPage } from '../common/pagination.js';
import { notFound } from '../common/not-found.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ConversationListParams } from './conversations.schemas.js';

const PREVIEW_LENGTH = 120;
const person = { select: { id: true, firstName: true, lastName: true } } as const;
const INCLUDE = {
  customer: person,
  assignedUser: person,
  messages: {
    where: { role: { in: ['USER', 'ASSISTANT', 'HUMAN_AGENT'] } },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 1,
  },
} satisfies Prisma.ConversationInclude;

type Row = Prisma.ConversationGetPayload<{ include: typeof INCLUDE }>;

const toListItem = (row: Row): ConversationListItem => ({
  id: row.id,
  channel: row.channel,
  status: row.status,
  locale: row.locale as Locale,
  activeAgent: row.activeAgent ?? undefined,
  customer: row.customer ?? undefined,
  assignedUser: row.assignedUser ?? undefined,
  lastMessageAt: row.lastMessageAt?.toISOString(),
  preview: row.messages[0]?.content.slice(0, PREVIEW_LENGTH),
  createdAt: row.createdAt.toISOString(),
});

/** Staff view of conversations (SPEC §26); replies and assignment come with the inbox (Stage 8.1). */
@Injectable()
export class ConversationsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    dealershipId: string,
    query: ConversationListParams,
  ): Promise<Page<ConversationListItem>> {
    const where: Prisma.ConversationWhereInput = {
      dealershipId,
      status: query.status,
      channel: query.channel,
    };
    const [rows, total] = await Promise.all([
      this.prisma.conversation.findMany({
        where,
        include: INCLUDE,
        orderBy: [{ lastMessageAt: { sort: 'desc', nulls: 'last' } }, { createdAt: 'desc' }],
        ...skipTake(query),
      }),
      this.prisma.conversation.count({ where }),
    ]);
    return toPage(rows.map(toListItem), total, query);
  }

  /** Full transcript, tool messages included (staff need to see what the agent did). */
  async get(dealershipId: string, id: string): Promise<ConversationDetail> {
    const row = await this.prisma.conversation.findFirst({
      where: { id, dealershipId },
      include: INCLUDE,
    });
    if (!row) throw notFound('Conversation');
    const messages = await this.prisma.message.findMany({
      where: { dealershipId, conversationId: id, role: { not: 'SYSTEM' } },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return {
      ...toListItem(row),
      handoffReason: row.handoffReason ?? undefined,
      handoffSummary: row.handoffSummary ?? undefined,
      messages: messages.map((m) => ({
        id: m.id,
        role: m.role,
        content: m.content,
        createdAt: m.createdAt.toISOString(),
      })),
    };
  }
}
