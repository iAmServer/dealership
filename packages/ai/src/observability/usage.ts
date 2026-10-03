import { BaseCallbackHandler } from '@langchain/core/callbacks/base';
import type { LLMResult } from '@langchain/core/outputs';
import type { TokenUsage } from '@dealership/types';

interface UsageMetadata {
  input_tokens?: number;
  output_tokens?: number;
  total_tokens?: number;
}

/** Adds up token usage across every model call in a run (OpenAI reports it per call). */
export class TokenUsageCollector extends BaseCallbackHandler {
  name = 'token-usage-collector';
  readonly usage: TokenUsage = { promptTokens: 0, completionTokens: 0, totalTokens: 0 };
  calls = 0;

  override handleLLMEnd(output: LLMResult): void {
    this.calls++;
    for (const generation of output.generations.flat()) {
      const metadata = (generation as { message?: { usage_metadata?: UsageMetadata } }).message
        ?.usage_metadata;
      if (!metadata) continue;
      this.add(metadata.input_tokens ?? 0, metadata.output_tokens ?? 0, metadata.total_tokens);
      return;
    }
    // Older integrations report it on llmOutput instead.
    const legacy = output.llmOutput?.tokenUsage as Partial<TokenUsage> | undefined;
    if (legacy)
      this.add(legacy.promptTokens ?? 0, legacy.completionTokens ?? 0, legacy.totalTokens);
  }

  private add(prompt: number, completion: number, total = prompt + completion): void {
    this.usage.promptTokens += prompt;
    this.usage.completionTokens += completion;
    this.usage.totalTokens += total;
  }
}
