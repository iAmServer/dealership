import { stripTags, type SpokenContext } from '@dealership/ai';
import type { VoiceCallEndReason } from '@dealership/config';
import { parseEnv, voiceAgentEnvSchema } from '@dealership/config/node';
import type { VoiceCallContext } from '@dealership/types';
import { defineAgent, llm, log, voice, type JobContext, type JobProcess } from '@livekit/agents';
import * as openai from '@livekit/agents-plugin-openai';
import * as silero from '@livekit/agents-plugin-silero';
import type { ReadableStream } from 'node:stream/web';
import { milliseconds } from 'date-fns';
import { OrpheusTTS } from './orpheus.js';
import { spokenGuard } from './spoken-guard.js';
import { VoiceApi } from './voice-api.js';

const TIME_LIMIT_MESSAGE =
  "We've reached the time limit for this call. You can call again anytime, or keep chatting. Thanks for calling!";
const ERROR_MESSAGE =
  "Sorry, I'm having trouble on my end. Someone from our team will follow up with you. Bye for now!";

/**
 * The voice sales agent (ADR-0011): the model runs here, the rules don't. Every tool
 * goes to the API, every sentence passes the spoken guard before Orpheus says it, and
 * captions never show vocal tags.
 */
class SalesVoiceAgent extends voice.Agent {
  constructor(
    options: voice.AgentOptions<unknown>,
    private readonly spoken: SpokenContext,
  ) {
    super(options);
  }

  override async llmNode(
    chatCtx: llm.ChatContext,
    toolCtx: llm.ToolContext,
    modelSettings: voice.ModelSettings,
  ) {
    const stream = await voice.Agent.default.llmNode(this, chatCtx, toolCtx, modelSettings);
    if (!stream) return null;
    const logger = log();
    return stream.pipeThrough(
      spokenGuard(
        () => this.spoken,
        (finding) => logger.warn({ finding }, 'Replaced a sentence before it was spoken'),
      ),
    ) as typeof stream;
  }

  override async transcriptionNode(
    text: ReadableStream<string | voice.TimedString>,
    modelSettings: voice.ModelSettings,
  ) {
    const captions = await voice.Agent.default.transcriptionNode(this, text, modelSettings);
    if (!captions) return null;
    return captions.pipeThrough(
      new TransformStream<string | voice.TimedString, string | voice.TimedString>({
        transform: (piece, controller) =>
          controller.enqueue(
            typeof piece === 'string' ? piece.replace(/\[[^\]\n]{1,40}\]\s*/g, '') : piece,
          ),
      }),
    ) as typeof captions;
  }
}

/** The call's tools as LiveKit tools: each one runs in the API, bound to the call. */
function callTools(
  context: VoiceCallContext,
  api: VoiceApi,
  spoken: SpokenContext,
  onHandoff: () => void,
) {
  return Object.fromEntries(
    context.tools.map((spec) => [
      spec.name,
      llm.tool({
        description: spec.description,
        parameters: spec.parameters as never,
        execute: async (args: unknown) => {
          const response = await api.tool(spec.name, args);
          spoken.results.push(response.result);
          if (response.handedOff) onHandoff();
          return response.speak ? { speak: response.speak, ...response.result } : response.result;
        },
      }),
    ]),
  );
}

export default defineAgent({
  prewarm: async (proc: JobProcess) => {
    proc.userData.vad = await silero.VAD.load();
  },
  entry: async (ctx: JobContext) => {
    const env = parseEnv(voiceAgentEnvSchema);
    const logger = log();
    const { callId } = JSON.parse(ctx.job.metadata || '{}') as { callId?: string };
    if (!callId) {
      logger.error('Dispatched without a call id');
      return ctx.shutdown('no call id');
    }
    const api = new VoiceApi(env.API_URL, env.VOICE_AGENT_SECRET, callId);
    const context = await api.context();
    await ctx.connect();

    let ending: VoiceCallEndReason | undefined;
    const end = async (reason: VoiceCallEndReason) => {
      if (ending) return;
      ending = reason;
      // The widget says why the call ended (a handoff, the time limit) from this attribute.
      await ctx.room.localParticipant
        ?.setAttributes({ 'call.end_reason': reason })
        .catch((error: unknown) => logger.warn({ error }, 'Setting the end reason'));
      await api.end(reason).catch((error: unknown) => logger.error({ error }, 'Ending the call'));
      ctx.shutdown(reason);
    };

    const spoken: SpokenContext = { results: [], customerMessages: [] };
    /** End once the goodbye has been said. */
    let endAfterSpeaking: VoiceCallEndReason | undefined;
    const chatCtx = llm.ChatContext.empty();
    for (const message of context.history)
      chatCtx.addMessage({ role: message.role, content: stripTags(message.content) });

    const agent = new SalesVoiceAgent(
      {
        instructions: context.instructions,
        chatCtx,
        tools: callTools(context, api, spoken, () => (endAfterSpeaking = 'HANDOFF')),
      },
      spoken,
    );
    const session = new voice.AgentSession({
      vad: ctx.proc.userData.vad as silero.VAD,
      stt: openai.STT.withGroq({
        model: 'whisper-large-v3-turbo',
        apiKey: env.GROQ_API_KEY,
        language: 'en',
      }),
      llm: openai.LLM.withGroq({
        model: env.AI_MODEL_VOICE ?? env.AI_MODEL,
        apiKey: env.GROQ_API_KEY,
        temperature: env.AI_TEMPERATURE,
      }),
      tts: new OrpheusTTS({ apiKey: env.GROQ_API_KEY, voice: env.VOICE_TTS_VOICE }),
      turnDetection: 'vad',
      // No markdown filter: it would strip Orpheus's vocal tags. The guard already shapes the text.
      ttsTextTransforms: ['filter_emoji'],
    });

    session.on(voice.AgentSessionEventTypes.UserInputTranscribed, (event) => {
      if (event.isFinal && event.transcript.trim()) spoken.customerMessages.push(event.transcript);
    });
    session.on(voice.AgentSessionEventTypes.ConversationItemAdded, ({ item }) => {
      if (item.type !== 'message' || (item.role !== 'user' && item.role !== 'assistant')) return;
      const text = item.textContent?.trim();
      if (!text) return;
      void api
        .turn(item.role === 'user' ? 'USER' : 'ASSISTANT', text)
        .then(({ handedOff, limited }) => {
          if (limited) endAfterSpeaking ??= 'TIME_LIMIT';
          else if (handedOff && item.role === 'user') endAfterSpeaking ??= 'STAFF_TOOK_OVER';
        })
        .catch((error: unknown) => logger.error({ error }, 'Saving a turn'));
    });
    session.on(voice.AgentSessionEventTypes.AgentStateChanged, (event) => {
      if (endAfterSpeaking && event.newState === 'listening') void end(endAfterSpeaking);
    });
    session.on(voice.AgentSessionEventTypes.Error, (event) => {
      logger.error({ error: event.error }, 'Voice session error');
      if (event.error && 'recoverable' in event.error && !event.error.recoverable) {
        endAfterSpeaking = 'ERROR';
        session.say(ERROR_MESSAGE);
      }
    });
    session.on(voice.AgentSessionEventTypes.Close, () => void end(ending ?? 'HANGUP'));

    const timer = setTimeout(
      () => {
        endAfterSpeaking = 'TIME_LIMIT';
        session.say(TIME_LIMIT_MESSAGE, { allowInterruptions: false });
      },
      milliseconds({ minutes: context.maxMinutes }),
    );
    ctx.addShutdownCallback(async () => {
      clearTimeout(timer);
      await end(ending ?? 'HANGUP');
    });

    await session.start({ agent, room: ctx.room });
    if (context.handedOff) {
      endAfterSpeaking = 'STAFF_TOOK_OVER';
      session.say(
        'A member of our team is already on this conversation. They will follow up with you. Bye!',
      );
    } else session.say(context.greeting);
  },
});
