# Learning signals (Stage 13.1) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Trace every assistant reply to its run, retrieval, tools, staff feedback and CRM outcomes, and capture learning signals idempotently, without changing agent behaviour.

**Architecture:** Four tables (Message.aiRunId, MessageFeedback, ConversationOutcome, LearningSignal) in one migration. Pure derivation rules in `packages/ai/src/learning` turn runs/events/tool calls/feedback/outcomes into signal drafts; a `learning-signals` BullMQ scan in `apps/worker` writes them with unique keys. Nest `learning` module serves feedback, trace and super-admin signal review.

**Tech Stack:** Prisma 7 / PostgreSQL, NestJS 12, BullMQ, Vitest, Next.js + next-intl.

**Spec:** `docs/superpowers/specs/2026-10-23-learning-signals-design.md`

## Global Constraints

- Every dealership-owned model: `dealershipId` first, `@@unique([dealershipId, id])`, composite FKs (ADR-0001).
- Every route: `@RequirePermissions` + `@Audited`/`@NotAudited`; other dealership's record → 404.
- `learning:review` granted to `SUPER_ADMIN` only — not `DEALERSHIP_ADMIN`.
- Signal evidence and feedback comments pass through `redactPersonalData`; secrets through `redactSecrets`.
- Writes keyed: signals `@@unique([dealershipId, idempotencyKey])`, outcomes `@@unique([dealershipId, sourceKey])`, feedback `@@unique([dealershipId, messageId, userId])`.
- Dates via date-fns (`subHours`), never millisecond arithmetic.
- UI strings in `en.json` and `fr-CA.json`.
- Model-facing tool output unchanged; baseline suite green.

## Review Focus

- Rescanning the same window twice → identical row counts (worker test runs the scan twice).
- Feedback on a USER/TOOL message or another dealership's message → 404 (API test).
- DEALERSHIP_ADMIN calling `/learning/signals` → 403 (API test).
- Redaction of an email/phone written inside free text (`"call me at 506-555-0199"`) → redacted (unit test).
- A lead created by `createLead` in conversation X is linked to X even if the customer has another conversation (worker test).

---

### Task 1: Taxonomy, permission and PII redaction (`@dealership/config`, `@dealership/types`)

**Files:** Create `packages/config/src/learning.ts`, `packages/config/src/redact-personal.ts` (+ tests); modify `packages/config/src/permissions.ts`, `packages/config/src/index.ts`, `packages/types/src/auth.ts`, `packages/types/src/learning.ts` (new) + index.

**Produces:**

- `LEARNING_CATEGORIES` (8 values from spec), `LEARNING_SIGNAL_TYPES: Record<LearningCategory, readonly string[]>`, `LEARNING_SCAN_WINDOW_HOURS = 48`, `LEARNING_SCAN_EVERY_MS` (15 min), `LEARNING_SCAN_SCHEDULER`, `LEARNING_JOB_OPTIONS`, `QUEUES.learningSignals = 'learning-signals'`.
- `redactPersonalData(value: unknown): unknown` — key-based (`/first_?name|last_?name|full_?name|^name$|email|phone|address|postal|zip|birth|licen[cs]e/i` → `'[REDACTED]'`), strings scrubbed of emails, phones (`[PHONE]`), Canadian postal codes, 13–19 digit runs; keeps VIN-shaped strings.
- Types: `LearningCategory`, `LearningSourceType`, `LearningSeverity`, `LearningSignalStatus`, `FeedbackRating`, `MessageFeedbackInput`, `LearningSignalItem`, `MessageTrace`.
- Tests: `redactPersonalData` cases incl. Review Focus; `ROLE_PERMISSIONS.DEALERSHIP_ADMIN` lacks `learning:review`, `SUPER_ADMIN` has it.

### Task 2: Schema and migration

**Files:** `packages/database/prisma/schema.prisma`, `packages/database/prisma/migrations/20261023150000_learning_signals/migration.sql` (via `prisma migrate dev --create-only`), `apps/api/test/fixtures.ts` (cleanup deletes learning rows, messages, runs, conversations first).

Models as in spec. Enums: `LearningSourceType`, `LearningCategory`, `LearningSeverity`, `LearningSignalStatus`, `FeedbackRating`, `OutcomeType`, `OutcomeLink`. Run `pnpm db:migrate` (never reset).

### Task 3: Trace links in the turn and the knowledge tool

**Files:** `apps/api/src/conversations/conversation-turn.service.ts` (assistant message gets `aiRunId`), `packages/ai/src/tools/catalog.ts` + `packages/ai/src/rag/...` (passage `documentId`/`chunkIndex` reach the ToolCall record only), tests in `apps/api/test/conversation-turn.test.ts`, `packages/ai/src/tools/tools.test.ts`.

`run()` returns `{ state, aiRunId }`; `save()` writes it. For retrieval: record a `knowledge.retrieved` AgentEvent with `{ query, passages: [{ documentId, chunkIndex, score }] }` when ids exist in match metadata, so the model's tool output is untouched.

### Task 4: Signal derivation rules (pure)

**Files:** `packages/ai/src/learning/rules.ts`, `rules.test.ts`, export from index.

**Produces:**

```ts
interface SignalDraft { idempotencyKey: string; sourceType; category; signalType: string; severity; evidence: Record<string, unknown>; conversationId?; aiRunId?; messageId?; toolCallId?; feedbackId?; outcomeId?; observedAt: Date }
signalsFromRun(run: RunFacts): SignalDraft[]           // events + tool calls + FAILED status
signalsFromFeedback(feedback: FeedbackFacts): SignalDraft[]
signalsFromOutcome(outcome: OutcomeFacts): SignalDraft[]
```

Keys: `event:<eventId>`, `tool:<toolCallId>`, `run:<runId>:failed`, `feedback:<id>:<category>:<updatedAt ISO>`, `outcome:<id>`. Evidence redacted with both redactors. Table from spec.

### Task 5: Learning worker (outcome ingestion + signal scan)

**Files:** `apps/worker/src/learning/scan.processor.ts`, `workers.ts`, `learning.test.ts`; `apps/worker/src/main.ts`.

`scanDealership(prisma, dealershipId, now)`: ingest outcomes from `LeadActivity` (CREATED → LEAD_CREATED, STATUS_CHANGED to QUALIFIED/APPOINTMENT_SET/WON/LOST) and `Appointment` (COMPLETED/NO_SHOW/CANCELLED → its type) updated in window; link via ToolCall `createLead`/`bookAppointment`/`bookTestDrive` result ids (`TOOL_CALL`), else customer's latest conversation started before the record (`CUSTOMER`), else skip. Then signals from runs completed in window, feedback updated in window, outcomes. `createMany({ skipDuplicates: true })`. `scanAll(prisma, now)`. Test: real Postgres, run twice, counts stable; Review Focus link case.

### Task 6: API — feedback, trace, signal review

**Files:** `apps/api/src/learning/{learning.module,feedback.controller,feedback.service,trace.service,signals.controller,signals.service,learning.schemas}.ts`, `app.module.ts`, `apps/api/test/learning.test.ts`; error codes if needed.

Routes per spec. Feedback service checks message is ASSISTANT in that dealership's conversation (else 404), upserts, redacts comment. Trace: message → aiRun (events, toolCalls), feedback, outcomes for conversation, signals with messageId/aiRunId. Signals: list (filters, page) + PATCH status (sets reviewedById/At). Tests: happy paths, 404s, 403 for DEALERSHIP_ADMIN, upsert idempotent.

### Task 7: Dashboard feedback control + baseline suite

**Files:** `apps/web/src/features/conversations/{MessageFeedback.tsx,Transcript.tsx}`, api client, `messages/en.json`, `messages/fr-CA.json`; conversation detail returns `feedback` (mine) per assistant message; `packages/ai/src/orchestrator/baseline.test.ts`.

Baseline: six scripted conversations (spec list), snapshot `{ tools, promptRefs, guardrail, requiresHuman }`.

### Task 8: Docs and verification

`docs/ROADMAP.md` Stage 13.1 (Phase 13 — Learning), `docs/adr/0012-learning-signals.md`, `docs/architecture.md` pointer. Run `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build`, commit.
