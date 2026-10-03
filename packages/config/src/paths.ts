import { existsSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';

/** The monorepo root (where pnpm-workspace.yaml lives), found from the current directory. */
export function repoRoot(start = process.cwd()): string {
  let dir = resolve(start);
  while (!existsSync(join(dir, 'pnpm-workspace.yaml'))) {
    const parent = dirname(dir);
    if (parent === dir) return resolve(start);
    dir = parent;
  }
  return dir;
}

/** Relative paths in configuration are relative to the repo root, so every app agrees on them. */
export function resolveFromRepoRoot(path: string): string {
  return isAbsolute(path) ? path : join(repoRoot(), path);
}
