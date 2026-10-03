import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

/** Loopback, private, link-local (cloud metadata), CGNAT and other non-public ranges. */
const PRIVATE = new BlockList();
for (const [network, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3],
] as const)
  PRIVATE.addSubnet(network, prefix, 'ipv4');
for (const [network, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const)
  PRIVATE.addSubnet(network, prefix, 'ipv6');

export function isPrivateAddress(address: string): boolean {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  if (mapped) return isPrivateAddress(mapped);
  const family = isIP(address);
  if (!family) return true;
  return PRIVATE.check(address, family === 4 ? 'ipv4' : 'ipv6');
}

export class BlockedHostError extends Error {
  constructor(host: string) {
    super(`${host} resolves to a private address`);
    this.name = 'BlockedHostError';
  }
}

export type HostGuard = (hostname: string) => Promise<void>;

/**
 * Refuses hosts that resolve to non-public addresses, so a dealership's website
 * URL can't make the crawler reach internal services (SSRF). Results are cached
 * for the crawl. `allowPrivate` is for local testing only.
 */
export function createHostGuard({ allowPrivate }: { allowPrivate: boolean }): HostGuard {
  const verdicts = new Map<string, Promise<void>>();
  return (rawHost) => {
    const host = rawHost.replace(/^\[|\]$/g, '').toLowerCase();
    if (allowPrivate) return Promise.resolve();
    let verdict = verdicts.get(host);
    if (!verdict) {
      verdict = (
        isIP(host) ? Promise.resolve([{ address: host }]) : lookup(host, { all: true })
      ).then((addresses) => {
        if (!addresses.length || addresses.some(({ address }) => isPrivateAddress(address)))
          throw new BlockedHostError(host);
      });
      verdicts.set(host, verdict);
    }
    return verdict;
  };
}
