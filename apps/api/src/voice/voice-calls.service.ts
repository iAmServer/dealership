import {
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { tz } from '@date-fns/tz';
import {
  getPrompt,
  promptRef,
  renderPrompt,
  speakable,
  stripTags,
  ToolExecutor,
  voiceArguments,
  voiceToolDefinitions,
  voiceView,
  VOICE_TOOLS,
} from '@dealership/ai';
import {
  MAX_CALL_MINUTES,
  resolveDealRules,
  VOICE_LOCALES,
  type VoiceCallEndReason,
} from '@dealership/config';
import type { AIConfig } from '@dealership/config/node';
import type { ChatSession, Prisma, VoiceCall } from '@dealership/database';
import type {
  HandoffSummary,
  Locale,
  StartVoiceCallResponse,
  ToolContext,
  ToolResult,
  VoiceCallContext,
  VoiceToolResponse,
  VoiceTurnResponse,
} from '@dealership/types';
import { addMinutes, differenceInMilliseconds, format, isAfter } from 'date-fns';
import { randomUUID } from 'node:crypto';
import { AI_CONFIG, TOOL_EXECUTOR } from '../ai/ai.tokens.js';
import { AuditService } from '../audit/audit.service.js';
import { ChatSessionService } from '../chat/chat-session.service.js';
import { apiError } from '../common/api-error.js';
import { notFound } from '../common/not-found.js';
import { ConversationsService } from '../conversations/conversations.service.js';
import { EscalationService } from '../escalation/escalation.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { LIVEKIT, type LiveKitRooms } from './livekit.js';

const VOICE_PROMPT = 'agent.voice';
/** Earlier messages the agent hears before the call starts. */
const HISTORY_LIMIT = 20;
/** What the call's tools identified or approved, kept between tool calls. */
type CallToolContext = Pick<ToolContext, 'customerId' | 'leadId' | 'appliedDiscounts'>;

const json = (value: unknown) => JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const asLocale = (locale: string): Locale => (locale === 'fr-CA' ? 'fr-CA' : 'en');

/**
 * Browser voice calls over LiveKit (Stage 12.2, ADR-0011). The widget starts a call;
 * the voice agent then runs the shared tools through this service, always against the
 * call's own dealership and conversation, and saves what was said to the conversation.
 */
@Injectable()
export class VoiceCallsService {
  private readonly logger = new Logger(VoiceCallsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: ChatSessionService,
    private readonly conversations: ConversationsService,
    private readonly escalation: EscalationService,
    private readonly audit: AuditService,
    @Inject(AI_CONFIG) private readonly ai: AIConfig,
    @Inject(TOOL_EXECUTOR) private readonly executor: ToolExecutor,
    @Inject(LIVEKIT) private readonly livekit: LiveKitRooms | null,
  ) {}

  /** Calls can be answered: LiveKit is configured and the Groq key is set. */
  available(): boolean {
    return Boolean(this.livekit && this.ai.apiKey);
  }

  async start(
    token: string | undefined,
    origin: string | undefined,
  ): Promise<StartVoiceCallResponse> {
    const session = await this.sessions.authenticate(token);
    await this.sessions.assertSocketOrigin(session.dealershipId, origin);
    const livekit = this.livekit;
    if (!livekit || !this.ai.apiKey) throw unavailable();
    const conversation = await this.prisma.conversation.findFirstOrThrow({
      where: { id: session.conversationId, dealershipId: session.dealershipId },
      select: { status: true, locale: true, customerId: true },
    });
    if (conversation.status !== 'ACTIVE')
      throw new ConflictException(apiError('CONFLICT', 'A person has this conversation'));
    if (!(VOICE_LOCALES as readonly string[]).includes(conversation.locale)) throw unavailable();
    await this.sessions.countMessage(session);
    await this.endStaleCall(session);

    const { dealershipId, conversationId } = session;
    const model = this.voiceModel();
    const run = await this.prisma.aIRun.create({
      data: {
        dealershipId,
        conversationId,
        agent: 'SALES',
        model: `groq:${model}`,
        promptVersion: promptRef(getPrompt(VOICE_PROMPT)),
      },
    });
    const call = await this.prisma.voiceCall.create({
      data: {
        dealershipId,
        conversationId,
        chatSessionId: session.id,
        roomName: `call-${randomUUID()}`,
        aiRunId: run.id,
        toolContext: json(await this.knownCustomer(dealershipId, conversation.customerId)),
      },
    });
    try {
      // The agent learns only the call's id: everything else it asks the API for.
      await livekit.open(call.roomName, JSON.stringify({ callId: call.id }));
    } catch (error) {
      this.logger.error(`Could not open LiveKit room for call ${call.id}`, error as Error);
      await this.finish(call, 'ERROR');
      throw unavailable();
    }
    await this.audit.record({
      action: 'voice_call.started',
      actorType: 'SYSTEM',
      dealershipId,
      entityType: 'VoiceCall',
      entityId: call.id,
      changes: { conversationId },
    });
    return {
      callId: call.id,
      url: livekit.url,
      token: await livekit.participantToken(
        call.roomName,
        `visitor-${session.id}`,
        MAX_CALL_MINUTES * 60,
      ),
      maxMinutes: MAX_CALL_MINUTES,
    };
  }

  /** The visitor hung up from the widget. */
  async hangUp(token: string | undefined, callId: string): Promise<void> {
    const session = await this.sessions.authenticate(token);
    const call = await this.prisma.voiceCall.findFirst({
      where: { id: callId, chatSessionId: session.id, status: 'ACTIVE' },
    });
    if (!call) throw notFound('Voice call');
    await this.finish(call, 'HANGUP');
  }

  // ─── The voice agent's internal API ─────────────────────────────────────────

  async context(callId: string): Promise<VoiceCallContext> {
    const call = await this.activeCall(callId);
    const { dealershipId, conversationId } = call;
    const [conversation, rulesRow, messages] = await Promise.all([
      this.prisma.conversation.findFirstOrThrow({
        where: { id: conversationId, dealershipId },
        include: { dealership: true },
      }),
      this.prisma.dealRules.findUnique({ where: { dealershipId } }),
      this.prisma.message.findMany({
        where: { dealershipId, conversationId, role: { in: ['USER', 'ASSISTANT', 'HUMAN_AGENT'] } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: HISTORY_LIMIT,
      }),
    ]);
    const { dealership } = conversation;
    const { advisorName } = resolveDealRules(dealership, rulesRow?.rules);
    const prompt = getPrompt(VOICE_PROMPT);
    return {
      callId: call.id,
      conversationId,
      promptVersion: promptRef(prompt),
      instructions: renderPrompt(prompt, {
        advisorName,
        dealershipName: dealership.name,
        // " in Moncton, NB", or nothing when the dealership has no address yet.
        location: [dealership.city, dealership.province].some(Boolean)
          ? ` in ${[dealership.city, dealership.province].filter(Boolean).join(', ')}`
          : '',
        today: format(new Date(), 'EEEE, MMMM d, yyyy', { in: tz(dealership.timeZone) }),
      }),
      greeting: `[warmly] Hi, this is ${advisorName} at ${dealership.name}. What can I help you find today?`,
      history: messages.reverse().map((message) => ({
        role: message.role === 'USER' ? ('user' as const) : ('assistant' as const),
        content: message.content,
      })),
      tools: voiceToolDefinitions(this.executor.definitions()).map(({ function: tool }) => ({
        name: tool.name,
        description: tool.description ?? '',
        parameters: tool.parameters as Record<string, unknown>,
      })),
      maxMinutes: MAX_CALL_MINUTES,
      handedOff: conversation.status !== 'ACTIVE',
    };
  }

  /** One tool call from the voice model, run as the call's dealership and conversation. */
  async runTool(callId: string, name: string, raw: unknown): Promise<VoiceToolResponse> {
    const call = await this.activeCall(callId);
    const args = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    const prepared = voiceArguments(name, args as Record<string, unknown>);
    const known = call.toolContext as CallToolContext;
    let current = known;
    let result: ToolResult;
    if (!prepared.ok) result = { tool: name, ok: false, errorCode: prepared.errorCode };
    else {
      const tools = this.executor.session({
        dealershipId: call.dealershipId,
        conversationId: call.conversationId,
        customerId: known.customerId,
        leadId: known.leadId,
        appliedDiscounts: known.appliedDiscounts,
        locale: 'en',
        aiRunId: call.aiRunId ?? undefined,
      });
      result = await tools.call(name, prepared.arguments, VOICE_TOOLS);
      const { customerId, leadId, appliedDiscounts } = tools.context;
      const updated: CallToolContext = { customerId, leadId, appliedDiscounts };
      current = updated;
      if (JSON.stringify(updated) !== JSON.stringify(known)) {
        await this.prisma.voiceCall.update({
          where: { id: call.id },
          data: { toolContext: json(updated) },
        });
        // Later chat turns and staff see the customer the call identified.
        if (customerId && customerId !== known.customerId)
          await this.prisma.conversation.updateMany({
            where: { id: call.conversationId, dealershipId: call.dealershipId, customerId: null },
            data: { customerId },
          });
      }
    }
    let handedOff = false;
    if (name === 'requestHumanHandoff' && result.ok && prepared.ok) {
      await this.handOff(call, prepared.arguments, current);
      handedOff = true;
    }
    return {
      result: { ...result, data: voiceView(name, result.data) },
      speak: speakable(result),
      handedOff,
    };
  }

  /** Something said on the call, saved to the conversation without vocal tags. */
  async saveTurn(
    callId: string,
    role: 'USER' | 'ASSISTANT',
    content: string,
  ): Promise<VoiceTurnResponse> {
    const call = await this.activeCall(callId);
    const { dealershipId, conversationId } = call;
    const text = stripTags(content).slice(0, 4000);
    let limited = false;
    if (role === 'USER') {
      try {
        await this.sessions.countMessage({ id: call.chatSessionId } as ChatSession);
      } catch (error) {
        if (!(error instanceof HttpException) || error.getStatus() !== HttpStatus.TOO_MANY_REQUESTS)
          throw error;
        limited = true;
      }
    }
    if (text) {
      const now = new Date();
      const [message] = await this.prisma.$transaction([
        this.prisma.message.create({
          data: {
            dealershipId,
            conversationId,
            role,
            content: text,
            metadata: json({ spoken: true, voiceCallId: call.id }),
          },
        }),
        this.prisma.conversation.update({
          where: { id: conversationId },
          data: { lastMessageAt: now },
        }),
      ]);
      await this.conversations.announce(dealershipId, conversationId, [message]);
    }
    const conversation = await this.prisma.conversation.findFirstOrThrow({
      where: { id: conversationId, dealershipId },
      select: { status: true },
    });
    return { handedOff: conversation.status !== 'ACTIVE', limited };
  }

  /** The agent ended the call (hang-up, handoff, time limit, error). Ending twice is fine. */
  async end(callId: string, reason: VoiceCallEndReason): Promise<void> {
    const call = await this.prisma.voiceCall.findUnique({ where: { id: callId } });
    if (!call) throw notFound('Voice call');
    if (call.status === 'ACTIVE') await this.finish(call, reason);
  }

  // ─── Helpers ────────────────────────────────────────────────────────────────

  private voiceModel(): string {
    return this.ai.voiceModel ?? this.ai.models.agents.SALES.model;
  }

  /** The conversation's customer and their latest open lead, for tools that need them. */
  private async knownCustomer(
    dealershipId: string,
    customerId: string | null,
  ): Promise<CallToolContext> {
    if (!customerId) return {};
    const lead = await this.prisma.lead.findFirst({
      where: { dealershipId, customerId, status: { notIn: ['WON', 'LOST'] } },
      orderBy: { updatedAt: 'desc' },
      select: { id: true },
    });
    return { customerId, ...(lead && { leadId: lead.id }) };
  }

  /** A call from this chat session still marked active: one at a time, unless it's past its limit. */
  private async endStaleCall(session: ChatSession): Promise<void> {
    const active = await this.prisma.voiceCall.findFirst({
      where: { chatSessionId: session.id, status: 'ACTIVE' },
    });
    if (!active) return;
    if (isAfter(addMinutes(active.startedAt, MAX_CALL_MINUTES), new Date()))
      throw new ConflictException(apiError('CONFLICT', 'A call is already in progress'));
    await this.finish(active, 'TIME_LIMIT');
  }

  private async activeCall(callId: string): Promise<VoiceCall> {
    const call = await this.prisma.voiceCall.findFirst({ where: { id: callId, status: 'ACTIVE' } });
    if (!call) throw notFound('Voice call');
    return call;
  }

  private async finish(call: VoiceCall, reason: VoiceCallEndReason): Promise<void> {
    const endedAt = new Date();
    const { count } = await this.prisma.voiceCall.updateMany({
      where: { id: call.id, status: 'ACTIVE' },
      data: { status: 'ENDED', endReason: reason, endedAt },
    });
    if (!count) return;
    if (call.aiRunId)
      await this.prisma.aIRun.updateMany({
        where: { id: call.aiRunId, dealershipId: call.dealershipId },
        data: {
          status: reason === 'ERROR' ? 'FAILED' : 'SUCCEEDED',
          completedAt: endedAt,
          latencyMs: differenceInMilliseconds(endedAt, call.startedAt),
        },
      });
    await this.livekit?.close(call.roomName).catch((error: unknown) => {
      // The room may already be gone (the visitor left, or it timed out).
      this.logger.debug(`Closing room ${call.roomName}: ${(error as Error).message}`);
    });
    await this.audit.record({
      action: 'voice_call.ended',
      actorType: 'SYSTEM',
      dealershipId: call.dealershipId,
      entityType: 'VoiceCall',
      entityId: call.id,
      changes: { reason },
    });
  }

  /** requestHumanHandoff on a call: the conversation waits for a person, as after a chat turn. */
  private async handOff(
    call: VoiceCall,
    args: Record<string, unknown>,
    known: CallToolContext,
  ): Promise<void> {
    const { dealershipId, conversationId } = call;
    const [conversation, toolCalls] = await Promise.all([
      this.prisma.conversation.findFirstOrThrow({
        where: { id: conversationId, dealershipId },
        include: { dealership: true, assignedUser: { select: { locale: true } } },
      }),
      call.aiRunId
        ? this.prisma.toolCall.findMany({
            where: { dealershipId, aiRunId: call.aiRunId },
            select: { tool: true },
            orderBy: { createdAt: 'asc' },
          })
        : [],
    ]);
    const department = (args.department as HandoffSummary['recommendedDepartment']) ?? 'SALES';
    const summary: HandoffSummary = {
      locale: asLocale(conversation.assignedUser?.locale ?? conversation.dealership.defaultLocale),
      customerLocale: 'en',
      reason: args.reason as HandoffSummary['reason'],
      recommendedDepartment: department,
      intent: 'SALES',
      ...(known.customerId && { customerId: known.customerId }),
      ...(known.leadId && { leadId: known.leadId }),
      conversationSummary: `Voice call: ${String(args.summary ?? '')}`,
      informationCollected: {},
      toolsExecuted: [...new Set(toolCalls.map((call) => call.tool))],
      toolResults: [],
    };
    const assignedUserId = conversation.assignedUserId
      ? undefined
      : await this.escalation.assigneeFor(dealershipId, department);
    await this.prisma.conversation.update({
      where: { id: conversationId },
      data: {
        status: 'AWAITING_HUMAN',
        handoffReason: summary.reason,
        handoffSummary: json(summary),
        ...(assignedUserId && { assignedUserId }),
      },
    });
    await this.conversations.announce(dealershipId, conversationId);
  }
}

const unavailable = () =>
  new ServiceUnavailableException(apiError('VOICE_UNAVAILABLE', 'Voice calls are not available'));
