# CLAUDE.md

Guidance for Claude Code when working in this repository.

- Read `docs/SPEC.md` (what to build) and `docs/ROADMAP.md` (what each stage contains) before starting work.
  Each roadmap stage is one PR and has a matching GitHub issue. Stay within the stage's scope.
- pnpm monorepo, ESM everywhere (`"type": "module"`, `NodeNext`). Relative imports in Node code need a `.js` extension.
- NestJS 12 is ESM-only. API tests use Vitest with `unplugin-swc` so decorator metadata is emitted.
  Don't use `import type` for classes Nest injects (the lint rule is disabled in `apps/api` for this reason).
- One ESLint config for the whole repo: root `eslint.config.mjs`. Add app-specific rules there as scoped blocks.
- Bilingual from day one (SPEC §46): every user-facing string goes in both `apps/web/messages/en.json`
  and `fr-CA.json`. A test fails if the catalogs' keys differ.
- Tenant isolation is enforced server-side; the LLM never supplies a `dealershipId` (SPEC §5, §41).
- Before pushing, run: `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build`.
- Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, ...).
