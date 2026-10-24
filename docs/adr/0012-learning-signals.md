# ADR-0012: Learning signals — trace first, learn later

- Status: Accepted
- Stage: 13.1

## Context

The sales agent should improve from what goes wrong, through two later pipelines: **memory learning**
(approved experiences retrieved at run time, Pinecone namespace `tenant-{id}-sales-memory`) and
**pattern learning** (recurring problems → hypotheses → proposals → evaluated, human-approved
releases). Neither may invent facts, change prices, override sales policies or change production on its
own, and model training is out of scope. Both need a record that did not exist.

The audit (Phase 0) found most of a turn already traced: `AIRun` (base prompt version, the model that
answered after a fallback, tokens, latency, status), `AgentEvent` (router and reception prompt refs,
guardrail blocks and corrections, model fallbacks, tool limit, handoff), `ToolCall` (redacted arguments
and results, including the passages `searchKnowledge` returned), and CRM outcomes in `LeadActivity` and
`Appointment.status`. The gaps:

1. An assistant `Message` was not linked to the `AIRun` that wrote it.
2. Retrieved passages had no chunk ids.
3. Nothing links a lead or appointment to the conversation that produced it (`Lead` has no
   `conversationId`).
4. `redactSecrets` removes credentials, not personal data.
5. No staff feedback on replies.
6. Sales and service prompts are not recorded per run (only the base, router and triage prompts). Left
   for the release phase, which needs it.

## Decision

- **Trace links.** `Message.aiRunId` is set on every assistant reply a run writes. It is a plain id read
  with `dealershipId`, not a foreign key: runs are append-only, and a key would force every test and
  clean-up to delete messages before runs. `ToolCall.trace` holds what a tool used that the model is not
  shown; `searchKnowledge` records `{ chunks: [{ documentId, chunkIndex, score }] }` there through
  `invocation.trace()`, so the model-facing output is unchanged.
- **Three kinds of data, kept apart.**
  - `LearningSignal` holds observed facts only. Its evidence has no cause field; causes are Phase 4
    hypotheses.
  - `MessageFeedback` holds a staff member's opinion: helpful or not, reason categories and a comment.
  - `ConversationOutcome` holds business results.
- **A closed taxonomy.** Signals carry:
  - a `sourceType` (`HUMAN`, `CRM`, `TOOL`, `EVALUATION`, `SYSTEM`);
  - a `category` enum (knowledge retrieval, grounding, tool selection, tool execution, sales
    conversation, lead qualification, booking and follow-up, human handoff);
  - a `signalType` from `LEARNING_SIGNAL_TYPES[category]` (`@dealership/config`), checked by the rules;
  - a `severity` and a review `status`.
- **Rules, not a model, write signals.** `signalsFromRun`, `signalsFromFeedback` and
  `signalsFromOutcome` (`packages/ai/src/learning/rules.ts`) are pure functions:
  - System signals come from guardrail blocks and corrections, model fallbacks, the tool limit, handoffs
    and failed runs.
  - Tool signals come from `NO_RELEVANT_KNOWLEDGE`, invalid tool calls and tool failures. A tool's
    expected outcomes (`VEHICLE_NOT_FOUND`) are not signals.
  - Human signals come from "not helpful" ratings.
  - CRM signals come from lost leads and no-shows.

  Internal error messages never reach the evidence, only the error code.

- **Idempotent by construction.** Every row has a unique key derived from its source:
  - signals: `event:<id>`, `tool:<id>`, `run:<id>:failed`, `feedback:<id>:<category>:<updatedAt>` or
    `outcome:<id>`;
  - outcomes: `lead-activity:<id>` or `appointment:<id>:<status>`;
  - feedback: one row per message and person.

  The worker writes with `createMany({ skipDuplicates })`, so a retried job, a repeated scan or an
  overlapping window adds nothing.

- **Existing worker.** A repeatable `learning-signals` BullMQ job rescans each dealership's last 48 hours
  every 15 minutes. It ingests outcomes first, then derives signals.
- **Outcome links.** An outcome belongs to the conversation whose `createLead`, `updateLead` or
  `createAppointment` tool call returned that id (`TOOL_CALL`). Failing that, it belongs to the
  customer's latest conversation started before the record (`CUSTOMER`); with neither, it is skipped.
  No column is added to `Lead`.
- **Personal data.** `redactPersonalData` (`@dealership/config`) removes values under personal keys
  (names, email, phone, address, postal code, birth date, licence). It also scrubs emails, phone numbers,
  postal codes and card-like numbers from all text, and keeps VINs, stock numbers and prices. It is
  applied, with `redactSecrets`, to signal evidence and feedback comments. Names inside free text are not
  detected; the review phase must still read evidence as possibly personal.
- **Access.**
  - Feedback: any staff member with `conversations:read`, on assistant replies of their own dealership.
    A SUPER_ADMIN, who belongs to no dealership, cannot rate.
  - Reply trace: `analytics:read`.
  - Signal review (`GET /learning/signals`, `PATCH /learning/signals/:id`): the new `learning:review`
    permission, which only SUPER_ADMIN has, inside the dealership chosen with `X-Dealership-Id`. It is
    the one permission `DEALERSHIP_ADMIN` does not get.
- **Baseline.** `packages/ai/src/orchestrator/baseline.test.ts` replays fixed conversations with a
  scripted model and pins their tools, events, prompt refs, guardrail result and handoff flag.

## Consequences

- Any reply can be traced, through `GET /conversations/:id/messages/:messageId/trace`, to:
  - its prompt and model versions, events and tool calls;
  - the chunks it retrieved;
  - staff feedback, CRM outcomes and signals.
- Later phases build on these tables: memory candidates from confirmed signals, pattern counts by
  `(category, signalType)` (indexed), and `EVALUATION` signals from the baseline. Signals are never
  deleted when a rating changes: a new rating adds signals under new keys, and the earlier ones stay as
  observed.
- `CUSTOMER` links can be wrong when a customer has several conversations. Pattern counting should
  weight them below `TOOL_CALL` links.
- The voice agent's tools (LiveKit branch, `checkOffer`, `VoiceCall`) and transcripts are not covered
  yet. When that branch merges, its turns need `Message.aiRunId` set too, and `CREATING_TOOLS` and the
  rules may need its tool names.
