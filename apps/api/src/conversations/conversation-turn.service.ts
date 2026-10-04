import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  AINotConfiguredError,
  fixedMessage,
  promptRef,
  getPrompt,
  threadIdFor,
  withAIRun,
  type DealershipAgentStateType,
  type Orchestrator,
  type ToolExecutor,
} from '@dealership/ai';
import type { Prisma } from '@dealership/database';
import type {
  AIModelSettings,
  AIRunRecorder,
  AgentName,
  ChatMessage,
  ChatProgress,
  HandoffDepartment,
  HandoffSummary,
  Locale,
} from '@dealership/types';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AISettingsService } from '../ai/ai-settings.service.js';
import {
  AI_RUN_RECORDER,
  CHAT_MODEL_FACTORY,
  ORCHESTRATOR,
  TOOL_EXECUTOR,
} from '../ai/ai.tokens.js';
import { toChatMessage } from '../chat/chat-mapping.js';
import { EscalationService } from '../escalation/escalation.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ConversationsService } from './conversations.service.js';

export interface TurnResult {
  reply?: ChatMessage;
  handedOff: boolean;
}

type ChatModelFactory = (settings: AIModelSettings) => BaseChatModel;

const asLocale = (value: string | null | undefined): Locale => (value === 'fr-CA' ? 'fr-CA' : 'en');
const AGENT_FOR_INTENT: Record<string, AgentName> = {
  SALES: 'SALES',
  SERVICE: 'SERVICE',
  RECEPTION: 'RECEPTION',
};
const json = (value: unknown) => value as Prisma.InputJsonValue;

/**
 * Answers a customer message (Stage 4.3): runs the orchestrator for the
 * conversation's dealership, records the AIRun, stores the reply and tool
 * results, and moves the conversation to staff on handoff (SPEC §27).
 */
@Injectable()
export class ConversationTurnService {
  private readonly logger = new Logger(ConversationTurnService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: AISettingsService,
    @Inject(ORCHESTRATOR) private readonly orchestrator: Orchestrator,
    @Inject(TOOL_EXECUTOR) private readonly executor: ToolExecutor,
    @Inject(AI_RUN_RECORDER) private readonly recorder: AIRunRecorder,
    @Inject(CHAT_MODEL_FACTORY) private readonly models: ChatModelFactory,
    private readonly conversations: ConversationsService,
    private readonly escalation: EscalationService,
  ) {}

  /** Assigns a handed-off, unassigned conversation to its department's escalation contact. */
  private async escalate(
    dealershipId: string,
    conversationId: string,
    department: HandoffDepartment | undefined,
  ): Promise<{ assignedUserId?: string }> {
    if (!department) return {};
    const current = await this.prisma.conversation.findFirst({
      where: { id: conversationId, dealershipId },
      select: { assignedUserId: true },
    });
    if (current?.assignedUserId) return {};
    const assignedUserId = await this.escalation.assigneeFor(dealershipId, department);
    return assignedUserId ? { assignedUserId } : {};
  }

  async respond(
    dealershipId: string,
    conversationId: string,
    text: string,
    onProgress?: (progress: ChatProgress) => void,
  ): Promise<TurnResult> {
    const conversation = await this.prisma.conversation.findFirstOrThrow({
      where: { id: conversationId, dealershipId },
      include: { dealership: true, assignedUser: { select: { locale: true } } },
    });
    // Staff have it: the assistant stays quiet until it's handed back.
    if (conversation.status !== 'ACTIVE') return { handedOff: true };
    const locale = asLocale(conversation.locale);
    const staffLocale = asLocale(
      conversation.assignedUser?.locale ?? conversation.dealership.defaultLocale,
    );
    const settings = await this.settings.resolve(dealershipId);

    let state: DealershipAgentStateType;
    try {
      const model = this.models(settings);
      onProgress?.({ stage: 'thinking' });
      state = await this.run(conversation, settings, model, text, {
        locale,
        staffLocale,
        onProgress,
      });
    } catch (error) {
      if (!(error instanceof AINotConfiguredError))
        this.logger.error(`Turn failed for conversation ${conversationId}`, error as Error);
      return this.unavailable(dealershipId, conversationId, locale, staffLocale, text);
    }
    return this.save(dealershipId, conversationId, state);
  }

  private run(
    conversation: {
      id: string;
      dealershipId: string;
      customerId: string | null;
      dealership: { name: string };
    },
    settings: AIModelSettings,
    model: BaseChatModel,
    text: string,
    {
      locale,
      staffLocale,
      onProgress,
    }: { locale: Locale; staffLocale: Locale; onProgress?: (progress: ChatProgress) => void },
  ): Promise<DealershipAgentStateType> {
    const { dealershipId, id: conversationId } = conversation;
    return withAIRun(
      this.recorder,
      {
        dealershipId,
        conversationId,
        agent: 'ORCHESTRATOR',
        model: `${settings.provider}:${settings.model}`,
        promptVersion: promptRef(getPrompt('assistant.base')),
      },
      async (run) =>
        (await this.orchestrator.invoke(
          {
            dealershipId,
            conversationId,
            channel: 'WEB_CHAT',
            locale,
            customerId: conversation.customerId ?? undefined,
            messages: [{ role: 'user', content: text, createdAt: new Date().toISOString() }],
          },
          {
            callbacks: run.callbacks,
            configurable: {
              thread_id: threadIdFor(dealershipId, conversationId),
              runtime: {
                model,
                tools: this.executor.session({
                  dealershipId,
                  conversationId,
                  customerId: conversation.customerId ?? undefined,
                  locale,
                  aiRunId: run.runId,
                }),
                dealershipName: conversation.dealership.name,
                staffLocale,
                fallbackLocale: locale,
                onEvent: async (type: string, payload?: unknown) => {
                  await run.event(type, payload);
                  if (type === 'tool.result')
                    onProgress?.({ stage: 'tool', tool: (payload as { tool: string }).tool });
                },
              },
            },
          },
        )) as DealershipAgentStateType,
    );
  }

  private async save(
    dealershipId: string,
    conversationId: string,
    state: DealershipAgentStateType,
  ): Promise<TurnResult> {
    const now = new Date();
    const reply = await this.prisma.$transaction(async (tx) => {
      if (state.turnToolResults.length)
        await tx.message.createMany({
          data: state.turnToolResults.map((result) => ({
            dealershipId,
            conversationId,
            role: 'TOOL' as const,
            content: JSON.stringify({
              tool: result.tool,
              ok: result.ok,
              errorCode: result.errorCode,
            }),
            toolCalls: json(result),
          })),
        });
      const message = await tx.message.create({
        data: {
          dealershipId,
          conversationId,
          role: 'ASSISTANT',
          content: state.response ?? '',
          metadata: state.guardrailViolation
            ? json({ guardrail: state.guardrailViolation })
            : undefined,
        },
      });
      await tx.conversation.update({
        where: { id: conversationId },
        data: {
          locale: state.locale,
          activeAgent: AGENT_FOR_INTENT[state.intent ?? ''] ?? 'ORCHESTRATOR',
          lastMessageAt: now,
          // Identified or created by a tool this turn (findCustomer, createLead); later turns' tools use it.
          ...(state.customerId && { customerId: state.customerId }),
          ...(state.requiresHuman && {
            status: 'AWAITING_HUMAN',
            handoffReason: state.handoffReason,
            handoffSummary: json(state.handoffSummary),
            ...(await this.escalate(
              dealershipId,
              conversationId,
              state.handoffSummary?.recommendedDepartment,
            )),
          }),
        },
      });
      return message;
    });
    await this.conversations.announce(dealershipId, conversationId, [reply]);
    return { reply: toChatMessage(reply), handedOff: state.requiresHuman };
  }

  /** No model (no key) or the model failed: a fixed reply, and staff take over. */
  private async unavailable(
    dealershipId: string,
    conversationId: string,
    locale: Locale,
    staffLocale: Locale,
    text: string,
  ): Promise<TurnResult> {
    const summary: HandoffSummary = {
      locale: staffLocale,
      customerLocale: locale,
      reason: 'AI_UNAVAILABLE',
      recommendedDepartment: 'RECEPTION',
      conversationSummary: `“${text}”`,
      informationCollected: {},
      toolsExecuted: [],
      toolResults: [],
    };
    const reply = await this.prisma.$transaction(async (tx) => {
      const message = await tx.message.create({
        data: {
          dealershipId,
          conversationId,
          role: 'ASSISTANT',
          content: fixedMessage('unavailable', locale),
        },
      });
      await tx.conversation.update({
        where: { id: conversationId },
        data: {
          status: 'AWAITING_HUMAN',
          handoffReason: 'AI_UNAVAILABLE',
          handoffSummary: json(summary),
          lastMessageAt: new Date(),
          ...(await this.escalate(dealershipId, conversationId, summary.recommendedDepartment)),
        },
      });
      return message;
    });
    await this.conversations.announce(dealershipId, conversationId, [reply]);
    return { reply: toChatMessage(reply), handedOff: true };
  }
}
