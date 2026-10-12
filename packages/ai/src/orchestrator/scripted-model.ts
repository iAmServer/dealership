import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AIMessage, type BaseMessage } from '@langchain/core/messages';
import type { ChatResult } from '@langchain/core/outputs';

export interface ScriptedCall {
  /** The system prompt of the call (first message). */
  system: string;
  messages: BaseMessage[];
  /** Names of the tools bound for this call (empty for plain calls like the router). */
  tools: string[];
  /** The text of the last human message (the customer's, or an automatic correction note). */
  lastHuman?: string;
}

export type ScriptedResponder = (call: ScriptedCall) => AIMessage | string;

/**
 * A deterministic chat model for scenario tests (SPEC §36): each call goes to a
 * responder that returns text or a tool call. It records every call.
 */
export class ScriptedChatModel extends BaseChatModel {
  readonly calls: ScriptedCall[];

  constructor(
    private readonly respond: ScriptedResponder,
    private readonly boundTools: string[] = [],
    calls: ScriptedCall[] = [],
  ) {
    super({});
    this.calls = calls;
  }

  _llmType(): string {
    return 'scripted';
  }

  override bindTools(tools: unknown[]): this {
    const names = tools.map(
      (tool) =>
        (tool as { function?: { name: string }; name?: string }).function?.name ??
        (tool as { name: string }).name,
    );
    return new ScriptedChatModel(this.respond, names, this.calls) as this;
  }

  async _generate(messages: BaseMessage[]): Promise<ChatResult> {
    const call: ScriptedCall = {
      system: messages[0] ? String(messages[0].content) : '',
      messages,
      tools: this.boundTools,
      lastHuman: [...messages]
        .reverse()
        .find((message) => message.getType() === 'human')
        ?.content.toString(),
    };
    this.calls.push(call);
    const reply = this.respond(call);
    const message = typeof reply === 'string' ? new AIMessage(reply) : reply;
    return { generations: [{ message, text: String(message.content) }] };
  }
}
