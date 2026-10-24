import { redactSecrets } from '@dealership/config';
import type { AIRunHandle, AIRunRecorder, AIRunStart, ToolCallRecorder } from '@dealership/types';
import type { Prisma, PrismaClient } from './generated/prisma/client.js';

const MAX_ERROR_LENGTH = 1000;
const json = (value: unknown) => redactSecrets(value) as Prisma.InputJsonValue;

/**
 * Records AI runs and their events (SPEC §31). Event payloads are redacted
 * (never log credentials), and every write is scoped to the run's dealership.
 */
export function createAIRunRecorder(prisma: PrismaClient): AIRunRecorder {
  return {
    async start(input: AIRunStart): Promise<AIRunHandle> {
      const { dealershipId } = input;
      const run = await prisma.aIRun.create({ data: { ...input } });
      return {
        id: run.id,
        async event(type, payload) {
          await prisma.agentEvent.create({
            data: {
              dealershipId,
              aiRunId: run.id,
              type,
              payload: payload === undefined ? undefined : json(payload),
            },
          });
        },
        async finish({ status, usage, latencyMs, errorMessage, agent, model }) {
          await prisma.aIRun.updateMany({
            where: { id: run.id, dealershipId },
            data: {
              status,
              latencyMs,
              ...(agent && { agent }),
              ...(model && { model }),
              completedAt: new Date(),
              promptTokens: usage?.promptTokens,
              completionTokens: usage?.completionTokens,
              totalTokens: usage?.totalTokens,
              errorMessage: errorMessage?.slice(0, MAX_ERROR_LENGTH),
            },
          });
        },
      };
    },
  };
}

/** Stores one ToolCall per tool execution (SPEC §31). Arguments arrive already redacted. */
export function createToolCallRecorder(prisma: PrismaClient): ToolCallRecorder {
  return {
    async record(call) {
      await prisma.toolCall.create({
        data: {
          ...call,
          arguments: json(call.arguments ?? {}),
          result: call.result === undefined ? undefined : json(call.result),
          trace: call.trace === undefined ? undefined : json(call.trace),
          errorMessage: call.errorMessage?.slice(0, MAX_ERROR_LENGTH),
        },
      });
    },
  };
}
