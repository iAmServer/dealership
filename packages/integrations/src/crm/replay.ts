/** One recorded API exchange: the request it answers and the response the API gave. */
export interface RecordedExchange {
  method: string;
  /** Matched against the start of the request URL. */
  url: string;
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
}

/**
 * A `fetch` that replays recorded responses in order (Stage 11.7: these tests can't
 * reach the live APIs). Each exchange is used once; an unexpected request fails.
 * Requests are kept so tests can check exactly what would have been sent.
 */
export function replayFetch(exchanges: RecordedExchange[]) {
  const queue = [...exchanges];
  const requests: {
    method: string;
    url: string;
    headers: Record<string, string>;
    body?: string;
  }[] = [];
  const fetchImpl = (async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = String(input);
    const method = init.method ?? 'GET';
    requests.push({
      method,
      url,
      headers: (init.headers ?? {}) as Record<string, string>,
      body: init.body === undefined ? undefined : String(init.body),
    });
    const index = queue.findIndex((e) => e.method === method && url.startsWith(e.url));
    if (index < 0) throw new Error(`No recorded response for ${method} ${url}`);
    const [exchange] = queue.splice(index, 1);
    return new Response(exchange!.body === undefined ? null : JSON.stringify(exchange!.body), {
      status: exchange!.status,
      headers: exchange!.headers,
    });
  }) as typeof fetch;
  return { fetch: fetchImpl, requests, remaining: () => queue.length };
}
