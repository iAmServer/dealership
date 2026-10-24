import type { VoiceCallEndReason } from '@dealership/config';
import type { VoiceCallContext, VoiceToolResponse, VoiceTurnResponse } from '@dealership/types';

/** A request to the API failed: the call can't go on safely. */
export class VoiceApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'VoiceApiError';
  }
}

/**
 * The API's internal voice routes, for one call (ADR-0011). The worker never names a
 * dealership: the API resolves everything from the call.
 */
export class VoiceApi {
  constructor(
    private readonly baseUrl: string,
    private readonly secret: string,
    readonly callId: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  context(): Promise<VoiceCallContext> {
    return this.request('GET', 'context');
  }

  tool(name: string, args: unknown): Promise<VoiceToolResponse> {
    return this.request('POST', `tools/${encodeURIComponent(name)}`, { arguments: args });
  }

  turn(role: 'USER' | 'ASSISTANT', content: string): Promise<VoiceTurnResponse> {
    return this.request('POST', 'turns', { role, content });
  }

  async end(reason: VoiceCallEndReason): Promise<void> {
    await this.request('POST', 'end', { reason });
  }

  private async request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const response = await this.fetchFn(
      `${this.baseUrl.replace(/\/$/, '')}/internal/voice/calls/${encodeURIComponent(this.callId)}/${path}`,
      {
        method,
        headers: {
          Authorization: `Bearer ${this.secret}`,
          ...(body !== undefined && { 'Content-Type': 'application/json' }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
    );
    if (!response.ok)
      throw new VoiceApiError(response.status, `${method} ${path}: ${response.status}`);
    return (response.status === 204 ? undefined : await response.json()) as T;
  }
}
