# Learning signals: Phase 0 (baseline) and Phase 1 (instrumentation)

## Intent

The sales agent should improve from what it gets wrong, without anyone retraining a model and without
the agent ever changing itself. Two later pipelines do the improving: memory learning (approved
experiences retrieved at run time) and pattern learning (recurring problems → proposals → evaluated,
human-approved releases). Both need the same raw material, which does not exist yet: a reliable record of
what happened in each interaction, what staff thought of it and how the sale turned out.

This stage builds that record. It changes nothing the customer sees.

## Goals

- Any assistant reply can be traced to its prompt and model version, the passages it retrieved, the tools
  it ran, the feedback staff gave it, and the CRM outcomes that followed.
- Problems are captured as **learning signals** from five sources (human, CRM, tool, evaluation, system),
  classified by a controlled taxonomy.
- Every background write is idempotent: a retried or repeated job never duplicates a signal or outcome.
- Personal data is redacted from everything this stage stores; every row belongs to one dealership.
- A baseline suite pins the agent's current behaviour, so later phases can prove they changed nothing (or
  improved something).

## Non-goals (later phases)

Memory candidates, redaction review queue and the `tenant-{id}-sales-memory` namespace (Phases 2–3);
pattern counting, hypotheses and proposals (4–5); evaluation against the baseline and releases (6); a
dashboard page for reviewing signals (it arrives with the Phase 2 review queue).

## Anti-goals

- The agent's replies, prompts, tools or retrieval change in any way.
- A signal claims a cause. Signals hold observed facts only; causes are hypotheses (Phase 4) and
  outcomes are their own table.
- A dealership's staff see, confirm or dismiss signals. Only a SUPER_ADMIN reviews them.
- Customer names, emails, phone numbers or addresses end up in signal evidence or feedback comments.

## Phase 0 audit (what exists today)

| Traced                                                 | Where                                                                                      |
| ------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| Base prompt version (`id@vN`)                          | `AIRun.promptVersion`                                                                      |
| Router / reception prompt refs                         | `AgentEvent` `router.intent`, `reception.topic`                                            |
| Model that answered (after fallback)                   | `AIRun.agent`, `AIRun.model`; `model.fallback` event                                       |
| Tokens, latency, status, error                         | `AIRun`                                                                                    |
| Tool calls, redacted args and results                  | `ToolCall`                                                                                 |
| Retrieved passages (title, url, language, score, text) | `ToolCall.result` of `searchKnowledge`                                                     |
| Guardrail blocks and corrections                       | `guardrail.blocked` / `guardrail.corrected` events; assistant `Message.metadata.guardrail` |
| Tool limit, handoff                                    | `agent.tool_limit`, `handoff.requested` events; `Conversation.handoffReason/Summary`       |
| CRM outcomes                                           | `LeadActivity` (status history), `Appointment.status`                                      |

Gaps, and what this stage does about each:

1. **An assistant `Message` is not linked to its `AIRun`.** Add `Message.aiRunId` (nullable, composite FK)
   and set it when the turn saves its reply. Older messages stay unlinked.
2. **Retrieved passages carry no chunk/document ids.** Add the chunk's `documentId` and `chunkIndex` to the
   recorded `ToolCall` result only (the executor records; the model-facing tool output is unchanged).
   _Builder: if the model-facing output and the recorded output are the same object, record a separate
   `knowledge.retrieved` AgentEvent instead._
3. **`Lead` has no `conversationId`.** Outcomes are linked to a conversation by the `createLead` /
   appointment-booking `ToolCall` result inside that conversation's runs (exact); failing that, by the
   conversation's customer and a lead/appointment created after the conversation started (marked
   `linkedBy: 'CUSTOMER'`). No column is added to `Lead` (the Stage 5.3 session owns that area).
4. **`redactSecrets` strips credentials only.** Add `redactPersonalData` (`@dealership/config`): key-based
   (name, email, phone, address, postal code, date of birth, licence) plus text patterns (emails, North
   American phone numbers, Canadian postal codes, card-like digit runs). VINs, stock numbers and prices
   stay. Applied to signal evidence and feedback comments.
5. **No staff feedback.** Added below.
6. **Per-agent prompt versions are partial** (sales/service prompts not recorded per run). Recorded as a
   gap for Phase 6; not fixed here.

## Schema (one migration)

All models follow ADR-0001: `dealershipId` first, `@@unique([dealershipId, id])`, composite FKs.

- `Message.aiRunId String?` → `AIRun`.
- `MessageFeedback`: `messageId` (assistant messages only), `userId`, `rating` (`HELPFUL` | `NOT_HELPFUL`),
  `reasons` (taxonomy categories, may be empty), `comment` (redacted, ≤ 1000 chars), timestamps.
  `@@unique([dealershipId, messageId, userId])`: saving again updates.
- `ConversationOutcome`: `conversationId`, `type` (`LEAD_CREATED`, `LEAD_QUALIFIED`, `APPOINTMENT_SET`,
  `LEAD_WON`, `LEAD_LOST`, `APPOINTMENT_COMPLETED`, `APPOINTMENT_NO_SHOW`, `APPOINTMENT_CANCELLED`),
  `leadId?`, `appointmentId?`, `linkedBy` (`TOOL_CALL` | `CUSTOMER`), `occurredAt`, `sourceKey`
  (e.g. `lead-activity:<id>`, `appointment:<id>:NO_SHOW`). `@@unique([dealershipId, sourceKey])`.
- `LearningSignal`: `sourceType` (`HUMAN` | `CRM` | `TOOL` | `EVALUATION` | `SYSTEM`), `category`
  (taxonomy enum), `signalType` (string from a controlled list per category in `@dealership/config`),
  `severity` (`NORMAL` | `HIGH` | `CRITICAL`), `status` (`OBSERVED` | `CONFIRMED` | `DISMISSED`),
  `evidence` (JSON, observed facts, redacted), optional links `conversationId`, `aiRunId`, `messageId`,
  `toolCallId`, `feedbackId`, `outcomeId`, `observedAt`, review fields (`reviewedById`, `reviewedAt`,
  `reviewNote`), `idempotencyKey`. `@@unique([dealershipId, idempotencyKey])`.
  Indexes for Phase 4 counting: `[dealershipId, category, signalType, observedAt]`, `[dealershipId, status]`.

Taxonomy (`LearningCategory`): `KNOWLEDGE_RETRIEVAL`, `GROUNDING`, `TOOL_SELECTION`, `TOOL_EXECUTION`,
`SALES_CONVERSATION`, `LEAD_QUALIFICATION`, `BOOKING_FOLLOW_UP`, `HUMAN_HANDOFF`.

## Signal sources (initial rules)

| Source | Observation                                 | Category / signalType                                                     | Severity |
| ------ | ------------------------------------------- | ------------------------------------------------------------------------- | -------- |
| SYSTEM | `guardrail.blocked`                         | GROUNDING / `guardrail_blocked`                                           | HIGH     |
| SYSTEM | `guardrail.corrected`                       | GROUNDING / `guardrail_corrected`                                         | NORMAL   |
| SYSTEM | `model.fallback`                            | TOOL_EXECUTION / `model_fallback`                                         | NORMAL   |
| SYSTEM | `agent.tool_limit`                          | TOOL_SELECTION / `tool_limit_reached`                                     | HIGH     |
| SYSTEM | `handoff.requested`                         | HUMAN_HANDOFF / `handoff_<reason>`                                        | NORMAL   |
| SYSTEM | AIRun `FAILED`                              | TOOL_EXECUTION / `run_failed`                                             | HIGH     |
| TOOL   | `searchKnowledge` → `NO_RELEVANT_KNOWLEDGE` | KNOWLEDGE_RETRIEVAL / `no_relevant_knowledge`                             | NORMAL   |
| TOOL   | any other failed ToolCall                   | TOOL_EXECUTION / `tool_failed`                                            | NORMAL   |
| HUMAN  | `NOT_HELPFUL` feedback                      | each chosen reason category (or SALES_CONVERSATION) / `staff_not_helpful` | NORMAL   |
| CRM    | `LEAD_LOST`                                 | LEAD_QUALIFICATION / `lead_lost`                                          | NORMAL   |
| CRM    | `APPOINTMENT_NO_SHOW`                       | BOOKING_FOLLOW_UP / `appointment_no_show`                                 | NORMAL   |

`EVALUATION` exists in the enum for the baseline/eval phases; nothing writes it yet. Rules live in one
table-driven module so Phase 4 can extend them.

## Background work

New BullMQ queue `learning-signals` in `apps/worker`, a repeatable scan every 15 minutes (like analytics).
Each scan, per dealership, over a rolling 48-hour window (runs, feedback, lead activities, appointments
updated in it): ingest outcomes, then derive signals. Every write uses its unique key with `createMany({
skipDuplicates })` (or upsert), so rescans and retries are no-ops. Retries: 3 attempts, exponential.
Feedback signals are also derived in the scan, not inline, so the API path stays simple.

## API

- `PUT /conversations/:id/messages/:messageId/feedback` (`conversations:read`, audited
  `message_feedback.save`), `DELETE` same path (removes your own). 404 for another dealership's message
  or a non-assistant message.
- `GET /conversations/:id/messages/:messageId/trace` (`analytics:read`): prompt/model, events, tool calls,
  retrieved passages, feedback, outcomes, signals.
- `GET /learning/signals` (filters: status, category, source, date range; paged) and
  `PATCH /learning/signals/:id` (`{ status: CONFIRMED | DISMISSED, note? }`, audited) — new permission
  `learning:review`, granted to `SUPER_ADMIN` only (not `DEALERSHIP_ADMIN`, which today gets every
  permission). Super admin selects the dealership with `X-Dealership-Id` as elsewhere.

## Dashboard

Helpful / Not helpful buttons under each assistant message in the conversation view; Not helpful opens
an optional reason picker (taxonomy) and comment. Strings in `en.json` and `fr-CA.json`.

## Baseline suite (Phase 0)

A handful of fixed conversations (sales enquiry with inventory search, knowledge question, knowledge
miss, booking, handoff request, guardrail-blocked price claim) replayed with the scripted model. Each
snapshot records the tools called, prompt refs, guardrail result and handoff flag. It runs in `pnpm test`
and must stay green through this stage.

## Constraints

Repo rules in `CLAUDE.md` (tenant isolation, decorators, both catalogs, date-fns, real-Postgres
integration tests with `testRunId()`/`cleanup()`). Two other sessions are open: the voice branch may also
edit `conversation-turn.service.ts`, and the Stage 5.3 migration may need re-ordering against this one.

## Calls made by Claude (please check)

- Trace endpoint behind `analytics:read` (it exposes internal events); feedback open to anyone with
  `conversations:read`.
- Rolling-window rescans instead of a cursor table; idempotency keys make them safe.
- No `Lead.conversationId`; outcomes link through tool calls, then customer.
- Model fallback filed under TOOL_EXECUTION (the taxonomy has no infrastructure category).
- No signals review page yet.
