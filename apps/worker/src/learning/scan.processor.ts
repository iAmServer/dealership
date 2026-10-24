import {
  signalsFromFeedback,
  signalsFromOutcome,
  signalsFromRun,
  type SignalDraft,
} from '@dealership/ai';
import { LEARNING_SCAN_WINDOW_HOURS } from '@dealership/config';
import type { OutcomeType, Prisma, PrismaClient } from '@dealership/database';
import { subHours } from 'date-fns';

/** Tools whose result names the lead or appointment they created (Stage 13.1). */
const CREATING_TOOLS = ['createLead', 'updateLead', 'createAppointment'];

const LEAD_STATUS_OUTCOME: Record<string, OutcomeType> = {
  QUALIFIED: 'LEAD_QUALIFIED',
  APPOINTMENT_SET: 'APPOINTMENT_SET',
  WON: 'LEAD_WON',
  LOST: 'LEAD_LOST',
};
const APPOINTMENT_STATUS_OUTCOME: Record<string, OutcomeType> = {
  COMPLETED: 'APPOINTMENT_COMPLETED',
  NO_SHOW: 'APPOINTMENT_NO_SHOW',
  CANCELLED: 'APPOINTMENT_CANCELLED',
};

export interface ScanResult {
  outcomes: number;
  signals: number;
}

type Link = { conversationId: string; linkedBy: 'TOOL_CALL' | 'CUSTOMER' };

/** The conversation whose tool call first named each id (`leadId` or `appointmentId`). */
async function toolCallLinks(
  prisma: PrismaClient,
  dealershipId: string,
  field: 'leadId' | 'appointmentId',
  ids: string[],
): Promise<Map<string, string>> {
  if (!ids.length) return new Map();
  const rows = await prisma.$queryRaw<{ id: string; conversationId: string }[]>`
    SELECT DISTINCT ON ("id") "id", "conversationId"
      FROM (
        SELECT tc."result"->>${field} AS "id", r."conversationId", tc."createdAt"
          FROM "ToolCall" tc
          JOIN "AIRun" r ON r."dealershipId" = tc."dealershipId" AND r."id" = tc."aiRunId"
         WHERE tc."dealershipId" = ${dealershipId}
           AND tc."status" = 'SUCCEEDED'
           AND tc."tool" = ANY(${CREATING_TOOLS})
           AND r."conversationId" IS NOT NULL
      ) calls
     WHERE "id" = ANY(${ids})
     ORDER BY "id", "createdAt" ASC`;
  return new Map(rows.map((row) => [row.id, row.conversationId]));
}

/** The customer's latest conversation that started before the record: a weaker link. */
async function customerLink(
  prisma: PrismaClient,
  dealershipId: string,
  customerId: string,
  before: Date,
): Promise<string | undefined> {
  const conversation = await prisma.conversation.findFirst({
    where: { dealershipId, customerId, createdAt: { lte: before } },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  return conversation?.id;
}

/** Reads CRM outcomes from lead history and appointments changed in the window. */
async function ingestOutcomes(
  prisma: PrismaClient,
  dealershipId: string,
  since: Date,
): Promise<number> {
  const [activities, appointments] = await Promise.all([
    prisma.leadActivity.findMany({
      where: {
        dealershipId,
        createdAt: { gte: since },
        OR: [
          { type: 'CREATED' },
          { type: 'STATUS_CHANGED', toValue: { in: Object.keys(LEAD_STATUS_OUTCOME) } },
        ],
      },
      include: { lead: { select: { customerId: true, createdAt: true } } },
    }),
    prisma.appointment.findMany({
      where: {
        dealershipId,
        updatedAt: { gte: since },
        status: {
          in: Object.keys(APPOINTMENT_STATUS_OUTCOME) as ('COMPLETED' | 'NO_SHOW' | 'CANCELLED')[],
        },
      },
      select: {
        id: true,
        status: true,
        leadId: true,
        customerId: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
  ]);
  const leadIds = [
    ...new Set([
      ...activities.map((a) => a.leadId),
      ...appointments.flatMap((a) => a.leadId ?? []),
    ]),
  ];
  const [byLead, byAppointment] = await Promise.all([
    toolCallLinks(prisma, dealershipId, 'leadId', leadIds),
    toolCallLinks(
      prisma,
      dealershipId,
      'appointmentId',
      appointments.map((a) => a.id),
    ),
  ]);
  const link = async (
    exact: string | undefined,
    customerId: string,
    createdAt: Date,
  ): Promise<Link | undefined> => {
    if (exact) return { conversationId: exact, linkedBy: 'TOOL_CALL' };
    const conversationId = await customerLink(prisma, dealershipId, customerId, createdAt);
    return conversationId ? { conversationId, linkedBy: 'CUSTOMER' } : undefined;
  };

  const rows: Prisma.ConversationOutcomeCreateManyInput[] = [];
  for (const activity of activities) {
    const type =
      activity.type === 'CREATED' ? 'LEAD_CREATED' : LEAD_STATUS_OUTCOME[activity.toValue ?? ''];
    const linked = await link(
      byLead.get(activity.leadId),
      activity.lead.customerId,
      activity.lead.createdAt,
    );
    if (!type || !linked) continue;
    rows.push({
      dealershipId,
      ...linked,
      type,
      leadId: activity.leadId,
      occurredAt: activity.createdAt,
      sourceKey: `lead-activity:${activity.id}`,
    });
  }
  for (const appointment of appointments) {
    const linked = await link(
      byAppointment.get(appointment.id) ??
        (appointment.leadId ? byLead.get(appointment.leadId) : undefined),
      appointment.customerId,
      appointment.createdAt,
    );
    if (!linked) continue;
    rows.push({
      dealershipId,
      ...linked,
      type: APPOINTMENT_STATUS_OUTCOME[appointment.status]!,
      leadId: appointment.leadId,
      appointmentId: appointment.id,
      occurredAt: appointment.updatedAt,
      // One outcome per status the appointment reached.
      sourceKey: `appointment:${appointment.id}:${appointment.status}`,
    });
  }
  if (!rows.length) return 0;
  return (await prisma.conversationOutcome.createMany({ data: rows, skipDuplicates: true })).count;
}

async function deriveSignals(
  prisma: PrismaClient,
  dealershipId: string,
  since: Date,
): Promise<SignalDraft[]> {
  const [runs, feedback, outcomes] = await Promise.all([
    prisma.aIRun.findMany({
      where: { dealershipId, startedAt: { gte: since }, status: { not: 'RUNNING' } },
      include: {
        events: { select: { id: true, type: true, payload: true, createdAt: true } },
        toolCalls: {
          select: { id: true, tool: true, status: true, errorMessage: true, createdAt: true },
        },
      },
    }),
    prisma.messageFeedback.findMany({
      where: { dealershipId, updatedAt: { gte: since } },
      include: { message: { select: { conversationId: true, aiRunId: true } } },
    }),
    prisma.conversationOutcome.findMany({ where: { dealershipId, createdAt: { gte: since } } }),
  ]);
  const replies = await prisma.message.findMany({
    where: { dealershipId, aiRunId: { in: runs.map((run) => run.id) } },
    select: { id: true, aiRunId: true },
  });
  const replyOf = new Map(replies.map((reply) => [reply.aiRunId, reply.id]));
  return [
    ...runs.flatMap((run) =>
      signalsFromRun({
        ...run,
        conversationId: run.conversationId ?? undefined,
        messageId: replyOf.get(run.id),
        promptVersion: run.promptVersion ?? undefined,
        errorMessage: run.errorMessage ?? undefined,
        events: run.events.map((event) => ({ ...event, payload: event.payload ?? undefined })),
        toolCalls: run.toolCalls.map((call) => ({
          ...call,
          errorMessage: call.errorMessage ?? undefined,
        })),
      }),
    ),
    ...feedback.flatMap((row) =>
      signalsFromFeedback({
        ...row,
        conversationId: row.message.conversationId,
        aiRunId: row.message.aiRunId ?? undefined,
        comment: row.comment ?? undefined,
      }),
    ),
    ...outcomes.flatMap(signalsFromOutcome),
  ];
}

/**
 * One dealership's scan (Stage 13.1): outcomes first, so this scan's signals can use them,
 * then signals. It re-reads a rolling window; every row has a unique key, so a retry, a
 * repeated scan or an overlapping window adds nothing twice.
 */
export async function scanDealership(
  prisma: PrismaClient,
  dealershipId: string,
  now = new Date(),
): Promise<ScanResult> {
  const since = subHours(now, LEARNING_SCAN_WINDOW_HOURS);
  const outcomes = await ingestOutcomes(prisma, dealershipId, since);
  const drafts = await deriveSignals(prisma, dealershipId, since);
  const signals = drafts.length
    ? (
        await prisma.learningSignal.createMany({
          data: drafts.map((signal) => ({
            ...signal,
            dealershipId,
            evidence: signal.evidence as Prisma.InputJsonValue,
          })),
          skipDuplicates: true,
        })
      ).count
    : 0;
  return { outcomes, signals };
}

export async function scanAllDealerships(
  prisma: PrismaClient,
  now = new Date(),
): Promise<ScanResult> {
  const dealerships = await prisma.dealership.findMany({ select: { id: true } });
  const total: ScanResult = { outcomes: 0, signals: 0 };
  for (const { id } of dealerships) {
    const result = await scanDealership(prisma, id, now);
    total.outcomes += result.outcomes;
    total.signals += result.signals;
  }
  return total;
}
