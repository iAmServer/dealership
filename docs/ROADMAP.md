# Dealership AI — Staged Roadmap

The 10 phases in [`SPEC.md`](SPEC.md) §40 are split into **stages**. Each stage is
sized to be **one PR / one Codex task**: it is independently mergeable, it leaves
`main` runnable, and it has its own acceptance criteria.

Rules that apply to every stage:

- Tests are written in the same stage as the code they cover (SPEC §36).
- Tenant isolation is checked server-side and tested in every stage that adds
  a dealership-owned query (SPEC §5).
- No stage may add a dependency that breaks the direction
  `LangGraph → AI Tools → NestJS Services → Provider Interfaces → Mock/Keyloop` (SPEC §41).
- No invented external contracts (Keyloop, Twilio, diagnostics). Interfaces + mocks only.
- CI (lint, typecheck, unit, integration) must be green before merge.

Legend: **Depends on** = stages that must be merged first.

---

## Phase 1 — Foundation (no AI)

Goal: SPEC §44 "Definition of Done". Split into 8 stages because §42 lists 21
deliverables, which is too much for one review.

### Stage 1.1 — Monorepo skeleton
**Depends on:** —

- pnpm workspace: `apps/{api,web,worker}`, `packages/{types,config,database,integrations,ai}` (empty `ai` placeholder only).
- `tsconfig.base.json`, ESLint (flat config, one root config), Prettier, `.editorconfig`.
- `apps/api`: NestJS on port 3001 with `GET /health`.
- `apps/web`: Next.js (App Router, SCSS, TanStack Query provider) on port 3000.
- `apps/worker`: Node process connecting to Redis with a BullMQ bootstrap (no queues yet).
- `packages/config`: zod-validated env loader; `.env.example` with only SPEC §38 vars.
- `docker-compose.yml`: PostgreSQL 16 + Redis 7 with healthchecks.
- Root scripts: `dev` (all three apps in parallel), `build`, `lint`, `typecheck`, `test`.
- GitHub Actions CI: install → lint → typecheck → test (Postgres + Redis services).

**Done when:** `pnpm install && docker compose up -d && pnpm dev` starts all three apps; `/health` returns 200; CI is green.

### Stage 1.2 — Database schema & Prisma
**Depends on:** 1.1

- `packages/database`: Prisma schema, generated client, exported `PrismaService` for Nest.
- Models (SPEC §7): Dealership, User, Customer, Vehicle, Lead, Appointment, ServiceRequest,
  ServiceRecord, Conversation, Message, KnowledgeSource, Document, DocumentChunk, AIRun,
  AgentEvent, ToolCall, AuditLog.
- Enums: roles (§6), vehicle condition/status/source (§8), channel, message role (§26),
  knowledge source type & ingestion status (§22), AIRun status.
- Every dealership-owned model: `dealershipId`, `createdAt`, `updatedAt`, composite
  indexes starting with `dealershipId`; `@@unique([dealershipId, vin])` etc.
- `pnpm db:migrate`, `pnpm db:reset`, `pnpm db:studio`.

**Done when:** the migration applies cleanly to an empty DB in CI. A schema test asserts every tenant model has `dealershipId`.

### Stage 1.3 — Seed system
**Depends on:** 1.2

- Deterministic seed (fixed faker seed), idempotent `pnpm db:seed`.
- **Rallye Demo Nissan** (fictional, clearly labelled demo): 50 vehicles, 25 customers,
  20 leads, 30 appointments, 30 service records, 10 knowledge document *records*
  (metadata only, not indexed yet), one user per role.
- A **second fictional dealership** with a small dataset. Tenant isolation tests need it.
- No real PII: `example.com` emails and `555-01xx` phone numbers.

**Done when:** `pnpm db:migrate && pnpm db:seed` gives the expected counts, and running it twice changes nothing.

### Stage 1.4 — Authentication
**Depends on:** 1.2

- `AuthModule`: email/password login with argon2 hashing.
- Short-lived JWT access token and a rotating refresh token in an httpOnly cookie. Refresh tokens are stored hashed so they can be revoked. Logout.
- Global `JwtAuthGuard`, `@Public()` opt-out, `GET /auth/me`.
- Rate-limit the login endpoint.

**Done when:** unit tests cover hashing, token issue and refresh, and refresh reuse detection. Integration tests show protected routes return 401 without a token.

### Stage 1.5 — RBAC & tenant isolation
**Depends on:** 1.4

- Permission map role → permissions (SPEC §6) in `packages/types`, single source of truth.
- `@RequirePermissions()` decorator + `PermissionsGuard`.
- `TenantContext` resolved **only** from the authenticated principal, never from the request body or query.
- Repository/service convention: every query takes `dealershipId` first (SPEC §5 example).
  Cross-tenant reads return 404, not 403, so the response doesn't reveal whether the record exists.
- `SUPER_ADMIN` cross-tenant access is explicit (a separate code path), never implicit.
- `AuditModule` (write-only for now): record auth events and permission denials.

**Done when:** a permission matrix test covers every role and every endpoint. Integration tests confirm a tenant A user can't read, list, or update tenant B records.

### Stage 1.6 — Provider interfaces & mock dealership provider
**Depends on:** 1.3, 1.5

- `packages/types`: Vehicle (§8), InventoryFilters, CustomerLookup, ServiceRecord,
  AppointmentSearch/Slot, CreateAppointmentRequest, Create/UpdateLeadRequest.
- `packages/integrations`: the `DealershipProvider` interface (§9) and a `DealershipProviderFactory`
  that returns a provider **scoped to one dealershipId** (see ADR-0002).
- `MockDealershipProvider` backed by the local Postgres tables.
- `packages/integrations/keyloop/` with the file structure from SPEC §10. Every method throws
  `NotImplementedError`. Env placeholders only, and `KEYLOOP_ENABLED=false`.
- `IntegrationsModule` picks the provider for each dealership from its config.

**Done when:** provider contract tests run against the mock. Tests confirm the factory never returns data from another tenant.

### Stage 1.7 — Read APIs & basic dashboard
**Depends on:** 1.6

- Thin read endpoints through services → provider: `GET /dealership`, `/vehicles`,
  `/vehicles/:id`, `/customers`, `/leads`, `/appointments`. Paginated, filtered, and DTOs validated with zod or class-validator.
- Web: login page, protected app shell with the SPEC §32 sidebar (unbuilt sections greyed out),
  and list/detail pages for dealership, vehicles, customers, leads, and appointments using TanStack Query.
  Zustand only for UI state such as the sidebar and filters.
- Playwright e2e: sign in → dashboard → each list page shows seeded data.

**Done when:** the SPEC §44 user journey passes as a Playwright test in CI.

### Stage 1.8 — Docs & Phase 1 sign-off
**Depends on:** 1.7

- `README.md` local setup, `docs/architecture.md`, and ADRs in `docs/adr/`.
- Run the SPEC §44 checklist on a clean clone.

---

## Phase 2 — Mock Dealership domain

Goal: the whole app works without Keyloop, including writes.

### Stage 2.1 — Inventory
**Depends on:** 1.8
- `InventoryModule`/`VehiclesModule`: search (make, model, year range, price range, body style,
  condition, status, features), get, and compare (2–4 vehicles).
- Availability is always read from the provider or the DB. Status values follow SPEC §8.
- Vehicle create/update endpoints for admins (needed for demo data management).

### Stage 2.2 — Customers, leads & audit
**Depends on:** 1.8
- Customer find by email or phone, create, update, plus a dedupe rule.
- Lead lifecycle (NEW → CONTACTED → QUALIFIED → APPOINTMENT → WON/LOST), assignment to a salesperson,
  source, vehicle of interest, and a `LeadActivity` history model.
- Audit interceptor that records every mutation (actor, entity, diff, no secrets).

### Stage 2.3 — Appointments & service
**Depends on:** 2.2
- Per-dealership scheduling config: department hours, slot length, capacity (bays and staff).
- `findAppointmentAvailability`, `createAppointment` with a transactional conflict check, cancel, and reschedule.
- Appointment types: SALES_VISIT, TEST_DRIVE, SERVICE.
- `ServiceRequest` CRUD and service history per vehicle and customer.
- Tests: double booking is impossible under concurrent requests.

---

## Phase 3 — Knowledge / RAG

### Stage 3.1 — Vector store abstraction
**Depends on:** 1.8
- `packages/ai/rag`: `VectorStore` interface (§24), `PineconeVectorStore`, `InMemoryVectorStore` (tests).
- `search()` **requires** `dealershipId` and always applies it as a metadata filter. One namespace per
  dealership is optional extra safety (decide in ADR-0004).
- OpenAI embeddings through LangChain. Model name comes from config.
- Tests: a query for tenant A never returns tenant B vectors, and a search without a dealershipId fails.

### Stage 3.2 — Ingestion pipeline & worker
**Depends on:** 3.1
- Loaders for PDF, DOCX, TEXT, and FAQ. Cleaning, metadata extraction, and chunking (§21 metadata).
- Persist Document and DocumentChunk rows in Postgres, then upsert vectors.
- BullMQ queues `knowledge-indexing` and `embedding-generation` in `apps/worker`. Status moves
  PENDING → PROCESSING → COMPLETED/FAILED, with `errorMessage`, counts, and `lastIndexedAt`.
- Upload API (local disk storage in dev, behind a `FileStorage` interface). Delete removes the vectors too.

### Stage 3.3 — Website crawler
**Depends on:** 3.2
- Playwright crawler: allowed domains from dealership config, URL normalization and dedupe,
  max depth and page limits, robots.txt respected, readable-content extraction, source URL kept.
- Crawl status tracking and scheduled re-index (repeatable BullMQ job).

### Stage 3.4 — Retriever & knowledge dashboard
**Depends on:** 3.2
- LangChain retriever wrapper with a fixed tenant filter. Internal `POST /knowledge/search` for debugging.
- Dashboard Knowledge page: sources, uploads, ingestion status, re-index, delete, and metadata.

---

## Phase 4 — AI foundation

### Stage 4.1 — AI core, state & observability
**Depends on:** 2.3, 3.4
- `packages/ai/langgraph/state`: `DealershipAgentState` (§12), serializable and scoped.
- Model config per dealership (model name, temperature) and versioned prompts in `packages/ai/prompts`.
- LangGraph checkpointer (Postgres saver in its own tables, no pgvector).
- `AIRun` and `AgentEvent` recording: token usage, latency, status.

### Stage 4.2 — Tool framework
**Depends on:** 4.1
- Typed tool definition: zod input schema plus a handler. `ToolContext` (dealershipId, conversationId,
  customerId) is **injected by the runtime and never part of the LLM-visible schema**.
- `packages/ai/tools/*` depend on a `ToolServices` port. `apps/api` implements it with Nest services.
- Executor: validation, timeout, error normalization, a `ToolCall` record per call, a failure counter
  that feeds the handoff rules.
- Tests: an LLM-supplied `dealershipId` is ignored or rejected, and invalid input never reaches a service.

### Stage 4.3 — Conversations, web chat & orchestrator shell
**Depends on:** 4.2
- `ConversationsModule`/`MessagesModule`, plus a public web-chat session tied to a dealership by a
  widget key, with anonymous customer identity and rate limiting.
- WebSocket gateway that streams assistant tokens and events.
- Orchestrator graph: intent router → (sales | service | reception | handoff) stubs.
- `requestHumanHandoff` tool and a structured handoff summary (§27).
- Guardrail layer (§28): output checks for claims not backed by tool results.
- **Scenario test harness** with a fake/scripted LLM so §36 scenarios are deterministic.

---

## Phase 5 — Sales Agent

### Stage 5.1 — Sales graph & inventory tools
**Depends on:** 4.3
- Sales graph: extract requirements → `searchInventory`/`getVehicle`/`compareVehicles` → respond → follow-up question.
- RAG node used only when the question is about policy or knowledge (§25 routing examples).
- Scenarios: "2026 Rogue" returns only vehicles from the tool, and a SOLD vehicle is never called available.

### Stage 5.2 — Leads, test drives, trade-in & finance info
**Depends on:** 5.1
- `findCustomer`, `createLead`, `updateLead`, test-drive booking (availability → confirm only after success).
- Trade-in pre-screen (collect info only, no valuation unless a tool provides one). Financing info comes from RAG.
- Handoff to sales or finance with a summary.

---

## Phase 6 — Service Agent

### Stage 6.1 — Service graph & diagnostics interface
**Depends on:** 4.3
- Symptom collection, clarifying questions, service category classification, and an inspection recommendation.
- `VehicleDiagnosticsProvider` interface (§15) and `MockVehicleDiagnosticsProvider`.
- Guardrail scenario: brake noise leads to an inspection recommendation and **no definitive diagnosis**.

### Stage 6.2 — Service tools & escalation
**Depends on:** 6.1, 2.3
- `getServiceHistory`, `findAppointmentAvailability`, `createAppointment`, `createServiceRequest`.
- Escalation to a service advisor when technician judgment is needed.

---

## Phase 7 — Reception Agent

### Stage 7.1 — Reception graph & routing
**Depends on:** 4.3, 3.4
- Hours, location, contact info, and departments through RAG.
- Routing to the sales, service, or finance graph or to a human. Final intent classifier tuning across all agents.
- Scenarios from §25 ("What time do you close?" → RAG, "Show me available Rogues" → inventory tool).

---

## Phase 8 — Staff dashboard

### Stage 8.1 — Conversations & handoff inbox
**Depends on:** 7.1
- Conversation list, transcript, customer and vehicle panel, AI/human status, live updates over WS.
- Handoff inbox with the structured summary, take-over, assignment, and hand-back to the AI.

### Stage 8.2 — Leads, customers, appointments, service UIs
**Depends on:** 8.1
- Full management screens with activity history and assignment.

### Stage 8.3 — AI activity, settings & analytics
**Depends on:** 8.1
- AI Activity: runs, tool calls, latency, tokens, failures.
- Settings: users and roles, AI config, escalation rules, integrations (Keyloop toggle stays disabled).
- Dashboard home metrics (§32) and the `AnalyticsModule` / `analytics` queue.

---

## Phase 9 — Automated follow-up

### Stage 9.1 — Notifications & consent
**Depends on:** 8.3
- `NotificationProvider` (§35), `MockNotificationProvider`, and a `TwilioNotificationProvider` stub (not required locally).
- Consent and opt-out model (STOP handling), quiet hours, per-customer rate limits, idempotency keys.
- `notifications` queue.

### Stage 9.2 — Follow-up rules & jobs
**Depends on:** 9.1
- Per-dealership follow-up rules (trigger, delay, max attempts, channel).
- Jobs: new lead, test drive completed, quote requested, no response, `appointment-reminders`.
- Follow-up agent drafts messages. Rules decide **whether** to send, never the LLM.
- Tests: duplicate triggers send one message, opted-out customers get none.

---

## Phase 10 — Keyloop integration (gated)

**Do not start** until all are true: dealership access granted, API capabilities confirmed,
auth method confirmed, approved docs available, and data mappings understood (SPEC §40 Phase 10).

- 10.1 `KeyloopClient` (auth, retries, rate limits) + `keyloop.types.ts` from the official docs.
- 10.2 `KeyloopMapper` + contract tests against recorded fixtures.
- 10.3 `KeyloopDealershipProvider` + `inventory-sync` / `crm-sync` jobs. Turned on per dealership through `KEYLOOP_ENABLED`.
- No agent or tool code changes. Only the provider selection changes.

---

## Later channels (after Phase 9)
- SMS inbound/outbound channel (Twilio provider), then voice. Both reuse the same graphs and set `channel` in state.

---

## Dependency overview

```
1.1 → 1.2 → 1.3 ─┐
          └→ 1.4 → 1.5 ─┴→ 1.6 → 1.7 → 1.8
1.8 → 2.1, 2.2 → 2.3
1.8 → 3.1 → 3.2 → 3.3, 3.4
(2.3 + 3.4) → 4.1 → 4.2 → 4.3
4.3 → 5.1 → 5.2
4.3 → 6.1 → 6.2
4.3 + 3.4 → 7.1 → 8.1 → 8.2, 8.3 → 9.1 → 9.2
(gated) → 10.x
```

Phases 2 and 3 can run in parallel after Stage 1.8. Phases 5, 6, and 7 can run in parallel after Stage 4.3.
