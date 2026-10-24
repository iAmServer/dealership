import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  AINotConfiguredError,
  FallbackChatModel,
  fixedMessage,
  modelRef,
  type ModelCircuitBreaker,
  promptRef,
  getPrompt,
  threadIdFor,
  withAIRun,
  type DealershipAgentStateType,
  type Orchestrator,
  type ToolExecutor,
} from '@dealership/ai';
import { resolveDealRules } from '@dealership/config';
import type { AIConfig } from '@dealership/config/node';
import type { Prisma } from '@dealership/database';
import type {
  AIModelSettings,
  AIRunRecorder,
  AgentName,
  ChatMessage,
  ChatProgress,
  ChatVehicle,
  HandoffDepartment,
  HandoffSummary,
  Locale,
  ModelFallback,
} from '@dealership/types';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import {
  AI_CONFIG,
  AI_RUN_RECORDER,
  CHAT_MODEL_FACTORY,
  MODEL_BREAKER,
  ORCHESTRATOR,
  TOOL_EXECUTOR,
} from '../ai/ai.tokens.js';
import { toChatMessage } from '../chat/chat-mapping.js';
import { mentionedVehicleIds, toChatVehicles } from '../chat/chat-vehicles.js';
import { EscalationService } from '../escalation/escalation.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ConversationsService } from './conversations.service.js';

export interface TurnResult {
  reply?: ChatMessage;
  handedOff: boolean;
}

export interface TurnOptions {
  /** Said on a voice call: the reply will be read aloud. */
  spoken?: boolean;
}

type ChatModelFactory = (settings: AIModelSettings, apiKey?: string) => BaseChatModel;

const asLocale = (value: string | null | undefined): Locale => (value === 'fr-CA' ? 'fr-CA' : 'en');
const AGENT_FOR_INTENT: Record<string, AgentName> = {
  SALES: 'SALES',
  SERVICE: 'SERVICE',
  RECEPTION: 'RECEPTION',
};
const agentFor = (intent: string | null | undefined): AgentName =>
  AGENT_FOR_INTENT[intent ?? ''] ?? 'ORCHESTRATOR';
const json = (value: unknown) => value as Prisma.InputJsonValue;
const orThrow = <T>(value: T | AINotConfiguredError): T => {
  if (value instanceof AINotConfiguredError) throw value;
  return value;
};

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
    @Inject(AI_CONFIG) private readonly ai: AIConfig,
    @Inject(ORCHESTRATOR) private readonly orchestrator: Orchestrator,
    @Inject(TOOL_EXECUTOR) private readonly executor: ToolExecutor,
    @Inject(AI_RUN_RECORDER) private readonly recorder: AIRunRecorder,
    @Inject(CHAT_MODEL_FACTORY) private readonly models: ChatModelFactory,
    @Inject(MODEL_BREAKER) private readonly breaker: ModelCircuitBreaker,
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

  /** The turn running for each conversation, so the next one waits for it. */
  private readonly running = new Map<string, Promise<unknown>>();

  /**
   * Turns of one conversation run one at a time, in order: a message sent while the
   * previous answer is still being written gets its own answer right after, with that
   * answer in its history, never a reply meant for the earlier message. (Per API
   * process; a conversation's socket and HTTP calls reach the same process.)
   */
  async respond(
    dealershipId: string,
    conversationId: string,
    text: string,
    onProgress?: (progress: ChatProgress) => void,
    { spoken = false }: TurnOptions = {},
  ): Promise<TurnResult> {
    const previous = this.running.get(conversationId) ?? Promise.resolve();
    const turn = previous
      .catch(() => undefined)
      .then(() => this.respondNow(dealershipId, conversationId, text, onProgress, spoken));
    this.running.set(conversationId, turn);
    try {
      return await turn;
    } finally {
      if (this.running.get(conversationId) === turn) this.running.delete(conversationId);
    }
  }

  private async respondNow(
    dealershipId: string,
    conversationId: string,
    text: string,
    onProgress: ((progress: ChatProgress) => void) | undefined,
    spoken: boolean,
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
    let turn: { state: DealershipAgentStateType; aiRunId: string };
    try {
      // The router always runs: without the key, fail here, before a run is recorded.
      this.modelsFor()('ORCHESTRATOR');
      onProgress?.({ stage: 'thinking' });
      turn = await this.run(conversation, text, {
        locale,
        staffLocale,
        onProgress,
        spoken,
      });
    } catch (error) {
      if (!(error instanceof AINotConfiguredError))
        this.logger.error(`Turn failed for conversation ${conversationId}`, error as Error);
      return this.unavailable(dealershipId, conversationId, locale, staffLocale, text);
    }
    return this.save(dealershipId, conversationId, turn.state, turn.aiRunId);
  }

  /**
   * Each agent's chat model (the platform's, ADR-0010), built on first use. It is
   * wrapped so a rate-limited, failing or slow model switches to the backup model
   * (Stage 8.5).
   */
  private modelsFor(
    onFallback?: (fallback: ModelFallback) => Promise<void>,
  ): (agent: AgentName) => BaseChatModel {
    const { agents, backup } = this.ai.models;
    const build = this.modelCache();
    const perAgent = new Map<AgentName, BaseChatModel>();
    return (agent) => {
      const cached = perAgent.get(agent);
      if (cached) return cached;
      const settings = agents[agent];
      const primary = build(settings);
      const useBackup = backup && modelRef(backup) !== modelRef(settings) ? backup : undefined;
      if (!useBackup) orThrow(primary);
      const model = new FallbackChatModel({
        agent,
        primary,
        primaryRef: modelRef(settings),
        ...(useBackup && { backup: orThrow(build(useBackup)), backupRef: modelRef(useBackup) }),
        breaker: this.breaker,
        breakerKey: modelRef(settings),
        onFallback,
      });
      perAgent.set(agent, model);
      return model;
    };
  }

  /** One chat model per model; a missing key is kept as its error. */
  private modelCache(): (settings: AIModelSettings) => BaseChatModel | AINotConfiguredError {
    const built = new Map<string, BaseChatModel | AINotConfiguredError>();
    return (settings) => {
      const key = modelRef(settings);
      if (!built.has(key)) {
        try {
          built.set(key, this.models(settings, this.ai.apiKey));
        } catch (error) {
          if (!(error instanceof AINotConfiguredError)) throw error;
          built.set(key, error);
        }
      }
      return built.get(key)!;
    };
  }

  private async run(
    conversation: {
      id: string;
      dealershipId: string;
      customerId: string | null;
      dealership: { name: string; city: string | null; province: string | null };
    },
    text: string,
    {
      locale,
      staffLocale,
      onProgress,
      spoken,
    }: {
      locale: Locale;
      staffLocale: Locale;
      onProgress?: (progress: ChatProgress) => void;
      spoken: boolean;
    },
  ): Promise<{ state: DealershipAgentStateType; aiRunId: string }> {
    const { dealershipId, id: conversationId } = conversation;
    const dealRules = await this.prisma.dealRules.findUnique({ where: { dealershipId } });
    const advisor = {
      name: resolveDealRules(conversation.dealership, dealRules?.rules).advisorName,
      city: conversation.dealership.city ?? '',
      province: conversation.dealership.province ?? '',
    };
    return withAIRun(
      this.recorder,
      {
        dealershipId,
        conversationId,
        agent: 'ORCHESTRATOR',
        model: modelRef(this.ai.models.agents.ORCHESTRATOR),
        promptVersion: promptRef(getPrompt('assistant.base')),
      },
      async (run) => {
        const fellBack = new Set<AgentName>();
        const { models } = this.ai;
        const modelFor = this.modelsFor(async (fallback) => {
          fellBack.add(fallback.agent);
          await run.event('model.fallback', fallback);
        });
        const state = (await this.orchestrator.invoke(
          {
            dealershipId,
            conversationId,
            channel: 'WEB_CHAT',
            spoken,
            locale,
            customerId: conversation.customerId ?? undefined,
            messages: [{ role: 'user', content: text, createdAt: new Date().toISOString() }],
          },
          {
            callbacks: run.callbacks,
            configurable: {
              thread_id: threadIdFor(dealershipId, conversationId),
              runtime: {
                model: modelFor('ORCHESTRATOR'),
                modelFor,
                tools: this.executor.session({
                  dealershipId,
                  conversationId,
                  customerId: conversation.customerId ?? undefined,
                  locale,
                  aiRunId: run.runId,
                }),
                dealershipName: conversation.dealership.name,
                advisor,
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
        )) as DealershipAgentStateType;
        // The run belongs to the agent that answered, on the model it used.
        const agent = agentFor(state.intent);
        const used = fellBack.has(agent) && models.backup ? models.backup : models.agents[agent];
        run.attribute(agent, modelRef(used));
        return { state, aiRunId: run.runId };
      },
    );
  }

  private async save(
    dealershipId: string,
    conversationId: string,
    state: DealershipAgentStateType,
    aiRunId: string,
  ): Promise<TurnResult> {
    if (state.guardrailViolation)
      this.logger.warn(
        `Fallback reply in conversation ${conversationId} (${state.intent ?? 'no intent'}): ${state.guardrailViolation}${state.guardrailDetail ? ` — ${state.guardrailDetail}` : ''}`,
      );
    const now = new Date();
    const vehicles = await this.vehiclesIn(dealershipId, state);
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
          // Traces the reply to its prompt, model, tools and retrieval (Stage 13.1).
          aiRunId,
          metadata: state.guardrailViolation
            ? json({ guardrail: state.guardrailViolation, detail: state.guardrailDetail })
            : vehicles.length
              ? json({ vehicles })
              : undefined,
        },
      });
      await tx.conversation.update({
        where: { id: conversationId },
        data: {
          locale: state.locale,
          activeAgent: agentFor(state.intent),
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

  /** The vehicles the reply talks about, with their photos, for the chat to show (never on a fallback reply). */
  private async vehiclesIn(
    dealershipId: string,
    state: DealershipAgentStateType,
  ): Promise<ChatVehicle[]> {
    if (state.guardrailViolation || !state.response) return [];
    const ids = mentionedVehicleIds(state.turnToolResults, state.response);
    if (!ids.length) return [];
    const rows = await this.prisma.vehicle.findMany({ where: { dealershipId, id: { in: ids } } });
    return toChatVehicles(ids, rows);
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
