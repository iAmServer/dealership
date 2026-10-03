import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BlockedHostError, createHostGuard, isPrivateAddress } from './host-guard.js';
import { openPlaywrightFetcher, type CrawlerFetcher } from './playwright-fetcher.js';

describe('host guard', () => {
  it('recognizes private, loopback, link-local and mapped addresses', () => {
    for (const ip of [
      '127.0.0.1',
      '10.1.2.3',
      '172.20.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '::1',
      'fd00::1',
      'fe80::1',
      '::ffff:127.0.0.1',
    ])
      expect(isPrivateAddress(ip), ip).toBe(true);
    for (const ip of ['8.8.8.8', '172.32.0.1', '2606:4700::1111'])
      expect(isPrivateAddress(ip), ip).toBe(false);
  });

  it('blocks hosts resolving to private addresses unless explicitly allowed', async () => {
    const guard = createHostGuard({ allowPrivate: false });
    await expect(guard('localhost')).rejects.toBeInstanceOf(BlockedHostError);
    await expect(guard('169.254.169.254')).rejects.toBeInstanceOf(BlockedHostError);
    await expect(guard('[::1]')).rejects.toBeInstanceOf(BlockedHostError);
    await expect(createHostGuard({ allowPrivate: true })('localhost')).resolves.toBeUndefined();
  });
});

/** A small site: a client-rendered page, a PDF, robots.txt only when asked. */
const routes: Record<string, [number, string, string]> = {
  '/': [
    200,
    'text/html',
    `<html lang="en"><body><main id="app">Loading…</main><script>
      document.getElementById('app').textContent = 'Rendered by JavaScript: open weekdays.';
    </script></body></html>`,
  ],
  '/brochure.pdf': [200, 'application/pdf', '%PDF-1.7'],
  '/robots.txt': [200, 'text/plain', 'User-agent: *\nDisallow: /private'],
};

let server: Server;
let origin: string;
let fetcher: CrawlerFetcher;

beforeAll(async () => {
  server = createServer((request, response) => {
    const [status, type, body] = routes[request.url ?? ''] ?? [404, 'text/html', 'Not found'];
    response.writeHead(status, { 'content-type': type }).end(body);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  fetcher = await openPlaywrightFetcher({
    userAgent: 'TestBot/1.0',
    guard: createHostGuard({ allowPrivate: true }),
    timeoutMs: 10_000,
  });
}, 60_000);

afterAll(async () => {
  await fetcher?.close();
  server?.close();
});

describe('Playwright fetcher (needs Chromium)', () => {
  it('returns the rendered HTML of client-side pages', async () => {
    const page = await fetcher.fetchPage(`${origin}/`);
    expect(page).toMatchObject({ status: 200, contentType: 'text/html' });
    expect(page.html).toContain('Rendered by JavaScript: open weekdays.');
  });

  it('reports status and type without rendering non-HTML or missing pages', async () => {
    expect(await fetcher.fetchPage(`${origin}/brochure.pdf`)).toMatchObject({ html: '' });
    expect((await fetcher.fetchPage(`${origin}/missing`)).status).toBe(404);
  });

  it('reads robots.txt', async () => {
    expect(await fetcher.fetchRobotsTxt(origin)).toContain('Disallow: /private');
  });

  it('refuses private hosts when they are not allowed', async () => {
    const strict = await openPlaywrightFetcher({
      userAgent: 'TestBot/1.0',
      guard: createHostGuard({ allowPrivate: false }),
      timeoutMs: 10_000,
    });
    try {
      await expect(strict.fetchPage(`${origin}/`)).rejects.toThrow(/BLOCKED_BY_CLIENT/);
      await expect(strict.fetchRobotsTxt(origin)).rejects.toBeInstanceOf(BlockedHostError);
    } finally {
      await strict.close();
    }
  });
});
