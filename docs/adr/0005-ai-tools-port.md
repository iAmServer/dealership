# ADR-0005: AI tools depend on a `ToolServices` port

- Status: Accepted
- Stage: 4.2

## Context

SPEC §18–19 and §41 fix the call chain: `LLM → Tool → NestJS service → DealershipProvider → Mock/Keyloop`.
The LLM must never reach SQL or Keyloop. It must never choose which dealership it acts for. Its arguments
are untrusted input. `packages/ai` should stay testable without Nest or a database.

## Decision

1. **Tools are typed definitions** (`defineTool`): a name, an English description, a zod input schema and a
   handler. The schema is the only thing the model sees, sent as JSON Schema with
   `additionalProperties: false`.
2. **Tenant and conversation come from `ToolContext`**, which the runtime builds from the authenticated
   conversation. A tool may not declare `dealershipId`, `conversationId`, `customerId` or `tenantId` as
   input, and `defineTool` throws at startup if it does. At run time the executor refuses calls where
   the model supplies any of them (`FORBIDDEN_ARGUMENT`).
3. **Handlers call a port, `ToolServices`**, never Prisma, providers or HTTP. `apps/api` implements it
   with its Nest services (`ApiToolServices`), so tenant checks, provider routing and business rules stay in
   one place. Later stages add inventory, leads, appointments and service to the port.
4. **The executor** (`ToolExecutor`) works in this order:
   - it validates input with the strict schema before anything reaches a service;
   - it applies a timeout (10 s default) and aborts the handler;
   - it normalizes errors to codes.

   Executor failures are `UNKNOWN_TOOL`, `INVALID_INPUT` (with issues the model can fix),
   `FORBIDDEN_ARGUMENT`, `TIMEOUT`, `UNAVAILABLE` and `INTERNAL`. The real message is recorded, never shown
   to the model. Business outcomes are `ToolError` codes such as `VEHICLE_NOT_FOUND`.

5. **Every call is a `ToolCall` row**, with redacted arguments, result, status, duration and the internal
   error. It is linked to the `AIRun` and its dealership.
6. **Failure counting feeds the handoff rules** (SPEC §27): a `ToolSession` counts executor failures, and
   2 in a row or 3 in a run means `needsHuman`. Business outcomes don't count: "not found" is an answer.
7. **Results are language-neutral** (codes and data). The agent writes the reply in the customer's
   language (ADR-0007).

## Consequences

- A prompt injection can't widen a tool's reach: the tenant isn't an argument, and every service call is
  scoped by the context.
- Tool definitions bind to every supported chat provider through LangChain's `bindTools`, including OpenAI,
  Anthropic, Groq, Gemini and Mistral.
- Adding a tool means extending the port, implementing it in `ApiToolServices` and writing tests.
  Integration tests run the real executor against PostgreSQL.
