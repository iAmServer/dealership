import { Injectable } from '@nestjs/common';
import type { Prisma } from '@dealership/database';
import type {
  ConversationCustomer,
  ConversationDetail,
  ConversationListItem,
  ConversationMessage,
  Locale,
  Page,
} from '@dealership/types';
import { skipTake, toPage } from '../common/pagination.js';
import { notFound } from '../common/not-found.js';
import { InventoryService } from '../inventory/inventory.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ConversationEventsService } from '../realtime/conversation-events.service.js';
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

export const toConversationMessage = (m: {
  id: string;
  role: ConversationMessage['role'];
  content: string;
  createdAt: Date;
}): ConversationMessage => ({
  id: m.id,
  role: m.role,
  content: m.content,
  createdAt: m.createdAt.toISOString(),
});

const VEHICLE = { select: { id: true, year: true, make: true, model: true, trim: true } } as const;

/** Staff view of conversations (SPEC §26). Inbox actions are in ConversationInboxService. */
@Injectable()
export class ConversationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly events: ConversationEventsService,
    private readonly inventory: InventoryService,
  ) {}

  /** Publishes new messages and the conversation's current state to live listeners. */
  async announce(
    dealershipId: string,
    conversationId: string,
    messages: Parameters<typeof toConversationMessage>[0][] = [],
  ): Promise<void> {
    for (const message of messages)
      await this.events.publish({
        type: 'message.created',
        dealershipId,
        conversationId,
        message: toConversationMessage(message),
      });
    const row = await this.prisma.conversation.findFirst({
      where: { id: conversationId, dealershipId },
      include: INCLUDE,
    });
    if (row)
      await this.events.publish({
        type: 'conversation.updated',
        dealershipId,
        conversation: toListItem(row),
      });
  }

  async list(
    dealershipId: string,
    query: ConversationListParams,
  ): Promise<Page<ConversationListItem>> {
    const where: Prisma.ConversationWhereInput = {
      dealershipId,
      status: query.status,
      channel: query.channel,
      assignedUserId: query.assignedUserId,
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
    const vehicleId = (row.handoffSummary as { vehicleId?: unknown } | null)?.vehicleId;
    const [customerDetails, vehicle] = await Promise.all([
      row.customerId ? this.customerPanel(dealershipId, row.customerId) : undefined,
      typeof vehicleId === 'string' ? this.vehicleOfInterest(dealershipId, vehicleId) : null,
    ]);
    return {
      ...toListItem(row),
      handoffReason: row.handoffReason ?? undefined,
      handoffSummary: row.handoffSummary ?? undefined,
      messages: messages.map(toConversationMessage),
      customerDetails,
      vehicleOfInterest: vehicle ? { ...vehicle, trim: vehicle.trim ?? undefined } : undefined,
    };
  }

  /** A local vehicle, or one the agent looked at in a live inventory (Merlin), which has no local row. */
  private async vehicleOfInterest(dealershipId: string, vehicleId: string) {
    const local = await this.prisma.vehicle.findFirst({
      where: { id: vehicleId, dealershipId },
      ...VEHICLE,
    });
    if (local) return local;
    const live = await this.inventory.get(dealershipId, vehicleId).catch(() => null);
    return (
      live && {
        id: live.id,
        year: live.year,
        make: live.make,
        model: live.model,
        trim: live.trim ?? null,
      }
    );
  }

  private async customerPanel(
    dealershipId: string,
    customerId: string,
  ): Promise<ConversationCustomer | undefined> {
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, dealershipId },
      include: { vehicles: VEHICLE },
    });
    if (!customer) return undefined;
    return {
      id: customer.id,
      firstName: customer.firstName,
      lastName: customer.lastName,
      email: customer.email ?? undefined,
      phone: customer.phone ?? undefined,
      preferredLocale: customer.preferredLocale as Locale,
      vehicles: customer.vehicles.map((v) => ({ ...v, trim: v.trim ?? undefined })),
    };
  }
}
