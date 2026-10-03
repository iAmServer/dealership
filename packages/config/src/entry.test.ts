import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const srcDir = dirname(fileURLToPath(import.meta.url));

/** Every source file reachable from `file` through relative imports. */
function reachable(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen;
  seen.add(file);
  const source = readFileSync(join(srcDir, file), 'utf8');
  for (const [, spec] of source.matchAll(/from '\.\/([^']+)\.js'/g)) reachable(`${spec}.ts`, seen);
  return seen;
}

describe('main entry', () => {
  it('stays browser-safe: no Node built-ins reachable from index.ts', () => {
    const offenders = [...reachable('index.ts')].filter((file) =>
      /from 'node:/.test(readFileSync(join(srcDir, file), 'utf8')),
    );
    expect(offenders).toEqual([]);
  });
});
