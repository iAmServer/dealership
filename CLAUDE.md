# CLAUDE.md

Guidance for Claude Code when working in this repository.

- Read `docs/SPEC.md` (what to build) and `docs/ROADMAP.md` (what each stage contains) before starting work.
  Each roadmap stage is one PR and has a matching GitHub issue. Stay within the stage's scope.
- pnpm monorepo, ESM everywhere (`"type": "module"`, `NodeNext`). Relative imports in Node code need a `.js` extension.
- NestJS 12 is ESM-only. API tests use Vitest with `unplugin-swc` so decorator metadata is emitted.
  Don't use `import type` for classes Nest injects (the lint rule is disabled in `apps/api` for this reason).
- One ESLint config for the whole repo: root `eslint.config.mjs`. Add app-specific rules there as scoped blocks.
- Dashboard UI follows `docs/DESIGN.md`. Use the CSS variables in `apps/web/src/styles/globals.scss`;
  never hard-code colors, and keep radii, fonts and shadows within that guide.
- Bilingual from day one (SPEC §46): every user-facing string goes in both `apps/web/messages/en.json`
  and `fr-CA.json`. A test fails if the catalogs' keys differ.
- Tenant isolation is enforced server-side; the LLM never supplies a `dealershipId` (SPEC §5, §41).
  Every API route needs `@RequirePermissions(...)`, `@AuthenticatedOnly()` or `@Public()`; a test enforces it.
  Read the dealership with `@CurrentTenant()` and pass `tenant.dealershipId` as the first service argument.
  Another dealership's record is `404 NOT_FOUND`, never `403`. See `docs/architecture.md` and ADRs 0001–0003.
- Every mutating route needs `@Audited('entity.action', 'Entity')` (or `@NotAudited(reason)` when the service
  writes its own events); a test enforces it. The interceptor stores the request body with secrets redacted.
- Lead status changes must follow `LEAD_STATUS_TRANSITIONS` (`@dealership/config`); writes go through
  `LeadWorkflowService`, which records `LeadActivity` history.
- Knowledge search goes through a `VectorStore` bound to one dealership (`packages/ai`, ADR-0004). Never query
  Pinecone directly. Inventory, availability, prices and customer data never come from RAG (SPEC §20).
- Dates use `date-fns` (time zones via `@date-fns/tz`); never hand-roll date math, offsets or durations
  (`getTime()` arithmetic, `* 60_000`, `Intl` parsing). Dealership-local days and times go through the
  `@dealership/config` helpers (`localDate`, `localMidnight`, `zonedTime`, `zonedParts`, `addDays`).
- API errors are `{ code, message }` with `ApiErrorCode` from `@dealership/types`. Add a new code there and
  translate it in both web catalogs.
- Integration tests use a real PostgreSQL. Create data with unique ids (`testRunId()`) and remove it in `afterAll`
  with `cleanup()` from `apps/api/test/fixtures.ts`, or run inside a rolled-back transaction.
- `pnpm test:e2e` (Playwright) needs `pnpm db:seed` and running servers. Run it for any dashboard change.
- Never run `prisma migrate reset` / `pnpm db:reset` without the user's explicit consent.
- Before pushing, run: `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build`.
- Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, ...).
