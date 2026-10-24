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
- **Bilingual (English / Canadian French) is built in from Stage 1.1, never added later** (SPEC §46).
  Every stage that adds user-facing text, prompts, knowledge, or messages ships both `en` and `fr-CA`,
  and its tests cover both.

Legend: **Depends on** = stages that must be merged first.

---

## Phase 1 — Foundation (no AI)

Goal: SPEC §44 "Definition of Done". Split into 8 stages because §42 lists 21
deliverables, which is too much for one review.

### Stage 1.1 — Monorepo skeleton

**Depends on:** —

- pnpm workspace: `apps/{api,web,worker}`, `packages/{types,config}`. `database`, `integrations` and `ai`
  are created by the stages that first give them content (1.2, 1.6, 3.1).
- `tsconfig.base.json`, ESLint (flat config, one root config), Prettier, `.editorconfig`.
- `apps/api`: NestJS on port 3001 with `GET /health`.
- `apps/web`: Next.js (App Router, SCSS, TanStack Query provider) on port 3000, with `next-intl`
  locale routing (`/en`, `/fr`), `en` and `fr-CA` message catalogs, and a language switcher.
- `packages/config`: shared `Locale` type (`'en' | 'fr-CA'`) and locale-aware formatters for CAD
  currency, dates, and phone numbers.
- Lint rule or test that fails when a message key exists in one catalog but not the other.
- `apps/worker`: Node process with a BullMQ-ready Redis connection. No queues yet; BullMQ itself arrives with the first queue in 3.2.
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
- Locale fields: `Dealership.defaultLocale` + `supportedLocales`, `User.locale`,
  `Customer.preferredLocale`, `Conversation.locale`, `Document.language`.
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
  20 leads, 30 appointments, 30 service records, 10 knowledge document _records_
  (metadata only, not indexed yet), one user per role.
- A **second fictional dealership** with a small dataset. Tenant isolation tests need it.
- No real PII: `example.com` emails and `555-01xx` phone numbers.
- Bilingual seed: about a third of customers prefer `fr-CA`. Knowledge documents come in both languages,
  some as EN/FR pairs and some in only one language, so cross-language retrieval can be tested.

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

- Permission map role → permissions (SPEC §6) in `packages/config` (runtime data; the `Permission` type is in `packages/types`), single source of truth.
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
- Every screen is fully translated. Users switch language, and the choice is saved to `User.locale`.
- API error responses carry stable codes that the web app translates, never English-only strings.
- Playwright e2e: sign in → dashboard → each list page shows seeded data, run in **both** `en` and `fr`.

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
- OpenAI embeddings through LangChain. Model name comes from config. The embedding model must be
  multilingual, so a French question retrieves English chunks and vice versa. Vector metadata adds `language`.
- Tests: a query for tenant A never returns tenant B vectors, and a search without a dealershipId fails.

### Stage 3.2 — Ingestion pipeline & worker

**Depends on:** 3.1

- Loaders for PDF, DOCX, TEXT, and FAQ. Cleaning, metadata extraction, and chunking (§21 metadata).
- Language detection per document (or per chunk for mixed documents), with an admin override. EN/FR
  versions of the same page can be linked as translations.
- Persist Document and DocumentChunk rows in Postgres, then upsert vectors.
- BullMQ queues `knowledge-indexing` and `embedding-generation` in `apps/worker`. Status moves
  PENDING → PROCESSING → COMPLETED/FAILED, with `errorMessage`, counts, and `lastIndexedAt`.
- Upload API (local disk storage in dev, behind a `FileStorage` interface). Delete removes the vectors too.

### Stage 3.3 — Website crawler

**Depends on:** 3.2

- Playwright crawler: allowed domains from dealership config, URL normalization and dedupe,
  max depth and page limits, robots.txt respected, readable-content extraction, source URL kept.
- Crawl both language versions of the dealership site (for example `/fr/` paths or `hreflang` links) and tag each page's language.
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
- `locale` in `DealershipAgentState`. Language is detected on the first message and follows the customer if
  they switch mid-conversation. The reply language always matches the customer. System prompts stay in
  English with an explicit "respond in {locale}, Canadian French register" instruction (see ADR-0007).
- LangGraph checkpointer (Postgres saver in its own tables, no pgvector).
- `AIRun` and `AgentEvent` recording: token usage, latency, status.

### Stage 4.2 — Tool framework

**Depends on:** 4.1

- Typed tool definition: zod input schema plus a handler. `ToolContext` (dealershipId, conversationId,
  customerId) is **injected by the runtime and never part of the LLM-visible schema**.
- `packages/ai/tools/*` depend on a `ToolServices` port. `apps/api` implements it with Nest services.
- Tool results stay language-neutral (codes and structured data), and the agent writes the customer-facing text.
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
- **Scenario test harness** with a fake/scripted LLM so §36 scenarios are deterministic. Every scenario
  runs in English and French, plus a mid-conversation language switch.
- Web-chat widget UI in both languages. The starting language comes from the page/browser and can be switched.
- Handoff summary is written in the assigned staff member's `User.locale`, and the transcript stays original.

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

### Stage 5.3 — Closing the deal: credit link, pickup or delivery, protection products

**Depends on:** 5.2, 9.1, 12.1

- The sales agent takes a customer from a quote to an agreed deal: vehicle, price (with any approved discount),
  cash, finance or lease, trade, protection products, pickup at the dealership or delivery for a fee.
  `recordDeal` recomputes the quote server-side, stores a `Deal` snapshot and moves the lead to a new
  `DEAL_AGREED` status through `LeadWorkflowService`. Staff move it to `WON` (or back) after paperwork.
- Quotes take protection products and delivery (taxed like the vehicle); cash deals get an all-in total.
- Credit application link: the dealership's own URL (Settings), sent by email or SMS only after the customer
  answers a clear yes to a fixed bilingual consent statement, by text or voice. The server checks the
  statement was said and classifies the reply itself; the statement, the verbatim reply, channel and time are
  stored (`CreditCheckRequest`) and audited. The message is a requested one: an opt-out still blocks it.
- Protection products are offered once, with their effect on the payment, and never again after a no.
- Settings → Closing: credit application URL, delivery offered / fee / area, protection products. The lead
  page shows the agreed deal and the consent record. Out of scope: e-signing, credit bureau integrations.
- Design: `docs/superpowers/specs/2026-10-23-closing-the-deal-design.md`. Tests: consent matcher and
  transitions, closing tools with fake services, API integration (deal, consent, opt-out, tenant isolation),
  a scripted closing scenario, Playwright for Settings → Closing.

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

### Stage 8.4 — Model per agent (#57)

**Depends on:** 8.3, 5.2, 6.2, 7.1

- Each agent (router/orchestrator, sales, service, reception, follow-up) can use its own provider and model,
  for example a fast, cheap model for routing and a stronger one for sales. An agent without its own setting
  uses the dealership default.
- Same catalog and rules as today: allowlisted models only, and a provider without an available key can't be
  picked. Capability flags (temperature, forced tool choice) are respected per agent.
- Settings → AI assistant shows the default plus per-agent overrides, in both languages.
- `AIRun` keeps recording the model actually used, so cost and quality can be compared per agent.
- Tests: an override applies only to its agent, removing it falls back to the default, and an
  unavailable provider is refused.

### Stage 8.5 — Backup provider (#58)

**Depends on:** 8.3 (8.4 if per-agent settings exist)

- A dealership picks a backup provider and model. It is used automatically when the chosen one is down or
  rate-limited: 429, 5xx, timeouts, connection errors or a missing key.
- It never switches on 4xx validation errors. A model's own safety refusal follows the provider's rules
  (Claude's server-side fallback is separate).
- Circuit breaker per dealership and provider: after repeated failures, go straight to the backup for a
  cool-down period, then retry the primary.
- The backup must support tool calling and stay within the catalog. Capability differences (temperature,
  forced tool choice) are handled by the model factory.
- Every switch is an `AgentEvent` (`model.fallback`, with reason). AI Activity shows how often it happens.
- Tests with a scripted failing model: a rate limit switches to the backup, a validation error doesn't,
  the breaker opens and closes, and the conversation continues in the customer's language.

### Stage 8.6 — Dealership-provided API keys (#59)

**Depends on:** 8.3

- A dealership can enter its own API key per provider in Settings. The key is then used instead of the
  platform's, so usage is billed to the dealership. Whether a dealership without its own key may use the
  platform key is a platform setting.
- **Encrypted at rest**: AES-256-GCM envelope encryption with a key from the environment, or a KMS in
  production. Each record stores a key id so keys can be rotated. An ADR records the design.
- **Never readable back**: the API returns only the provider, the last 4 characters, a status and the
  date it was last verified. Keys are never logged, audited in plain text, or sent to the browser after
  saving. A redaction test covers logs, audit and errors.
- The key is checked with a cheap test call when saved, and can be replaced or removed. Only
  `dealership:manage` can manage keys, and every change is audited without the secret.
- Usage per dealership and provider (tokens from `AIRun`) is reported in AI Activity for billing.
- Tests: tenant isolation (a dealership's key is never used for another), encryption round trip and
  rotation, and fallback behaviour when a dealership key is revoked.

---

## Phase 9 — Automated follow-up

### Stage 9.1 — Notifications & consent

**Depends on:** 8.3

- `NotificationProvider` (§35), `MockNotificationProvider`, and a `TwilioNotificationProvider` stub (not required locally).
- Consent and opt-out model (STOP **and ARRÊT/ARRET** handling), quiet hours, per-customer rate limits, idempotency keys.
- `notifications` queue.

### Stage 9.2 — Follow-up rules & jobs

**Depends on:** 9.1

- Per-dealership follow-up rules (trigger, delay, max attempts, channel).
- Jobs: new lead, test drive completed, quote requested, no response, `appointment-reminders`.
- Follow-up agent drafts messages. Rules decide **whether** to send, never the LLM.
- Messages go out in `Customer.preferredLocale`. Templates exist in both languages, and an untranslated template blocks the send rather than falling back silently.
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

## Phase 11 — Third-party CRM & DMS integrations

Each dealership picks the systems it already uses. Agents and tools never change: only the provider
behind them does (SPEC §9, §18–19). Partner systems come first, as the dealerships we target use them;
each of those stages is **gated** like Phase 10.

**Gate** for the partner stages (11.2–11.5): partner or dealership API access granted, capabilities and
auth method confirmed, approved documentation available, and data mappings understood. Until then a
stage may only prepare: no client is written against guessed endpoints.

### Stage 11.1 — Separate CRM and DMS providers, integration settings (#68)

**Depends on:** 8.6 (encrypted credentials), 6.2

- Split `DealershipProvider` into a `CrmProvider` (customers, leads, lead activities) and a `DmsProvider`
  (inventory, appointments, service history), so a dealership can pair, for example, VinSolutions with CDK.
  The mock and Keyloop implement both; `DealershipProviderFactory` composes the dealership's choices.
- Per-dealership `crmProvider` and `dmsProvider` settings, each with its own connection credentials.
  These are encrypted at rest with Stage 8.6's design, and never readable back.
- Settings → Integrations, in both languages:
  - pick a provider for each side;
  - enter credentials, then a **Test connection** call;
  - see the status and the last sync time.
- Sync foundation (`crm-sync`, `inventory-sync` queues):
  - external id mapping, so a record is never imported twice;
  - idempotent upserts;
  - the system of record wins on conflict;
  - per-provider rate limits;
  - failures shown in the dashboard instead of failing silently.
- Contract test suite every provider must pass, run against the mock.
- Tests:
  - tenant isolation of credentials and synced records;
  - a provider outage turns tool calls into `UNAVAILABLE` (and handoff), never into invented data.

### Stage 11.2 — VinSolutions CRM (gated) (#69)

**Depends on:** 11.1 · **Gate:** Cox Automotive partner access

- `VinSolutionsClient` (auth, retries, rate limits) and types from the official docs.
- Mapper and contract tests against recorded fixtures.
- `VinSolutionsCrmProvider`: customer lookup, lead create/update, lead activities. The lead source is
  recorded as the AI assistant.

### Stage 11.3 — Elead / CDK via Fortellis (gated) (#70)

**Depends on:** 11.1 · **Gate:** CDK Fortellis marketplace approval

- Fortellis client (OAuth, subscriptions, retries) and types from the official API specs.
- `EleadCrmProvider` (customers, leads, activities) and `CdkDmsProvider` (inventory, service appointments,
  repair order history), each usable on its own.
- Mappers and contract tests against recorded fixtures.

### Stage 11.4 — DealerSocket / Reynolds (gated) (#71)

**Depends on:** 11.1 · **Gate:** DealerSocket or Reynolds partner access

- Client, types, mapper and contract tests, as above.
- `DealerSocketCrmProvider`. A Reynolds DMS provider only if the access granted covers it.

### Stage 11.5 — PBS and Dealertrack DMS (gated) (#72)

**Depends on:** 11.1 · **Gate:** PBS / Dealertrack partner access

- Common Canadian DMS systems.
- `PbsDmsProvider` and `DealertrackDmsProvider` cover inventory, service appointments and service history.
- Mappers handle French data and Canadian formats: postal codes, phone numbers, kilometres, and
  amounts in CAD.

### Stage 11.6 — ADF/XML lead delivery (#73)

**Depends on:** 11.1

- Works with almost any dealer CRM, with no partner program: every lead the assistant creates or updates
  is also sent as an ADF/XML email to the CRM's lead address.
- The email is sent through the `notifications` queue, with retries and idempotency.
- Delivery-only: the CRM provider for lookups stays the mock or another provider.
- XML escaping, schema validation, and a test covering both languages.

### Stage 11.7 — HubSpot and Salesforce adapters (#74)

**Depends on:** 11.1

- Open APIs, so not gated:
  - HubSpot uses a private-app token;
  - Salesforce uses OAuth 2.0 with a connected app, and supports Automotive Cloud objects where enabled.
- `HubSpotCrmProvider` and `SalesforceCrmProvider`: contact lookup, deal or lead create/update, notes.
- Custom field mapping is configured per dealership.
- Contract tests against recorded fixtures (this environment can't reach the live APIs).

---

## Later channels (after Phase 9)

- SMS inbound/outbound channel (Twilio provider), then phone voice. Both reuse the same graphs and set `channel` in state.

### Stage 12.1 — Voice calls with the assistant in the widget

**Depends on:** 4.3, 8.6

- The widget's Call button starts a voice call with the assistant in the browser, instead of dialing a
  phone number (the number setting is removed). Calling can only be offered with a Groq or OpenAI key.
- The browser detects turns, sends each utterance over `/chat/voice`, plays the reply sentence by sentence,
  and never listens while it plays, so the assistant can't hear itself (an Interrupt button stops it).
  The server transcribes each utterance (Whisper), ignores echoes of its recent replies, answers it as a
  spoken turn of the same conversation (guardrails, handoff, history), and speaks the reply: Groq Orpheus
  in English, OpenAI in French, otherwise the browser's voice.
- ADR-0009. Tests: speech services with a fake provider, the voice gateway end to end with fake speech
  (hearing, speaking, browser fallback, voice failure, interruption, echoes, refusals), and a Playwright
  call with a fake microphone.

### Stage 12.2 — Voice calls over LiveKit, an agent that sells

**Depends on:** 12.1, 5.2

- Replaces Stage 12.1's WebSocket call. The widget's Call button joins a LiveKit room over WebRTC; a LiveKit
  Agents worker (`apps/voice-agent`, LiveKit Cloud first, self-hostable) talks with Groq Whisper v3 Turbo,
  the Groq LLM and Orpheus. Voice interruption works. English only; no Call button in French yet.
- The backend is the brain: the worker runs the chat agent's tools through an internal API bound to a
  `VoiceCall` row (the dealership comes from the call, never the model). Tool results carry a short spoken
  summary; voice views give at most 3 vehicles and no VINs or URLs.
- Payments: every number comes from a tool, every spoken quote ends with "That's an estimate, subject to
  credit approval", and each sentence is checked before it is spoken (numbers must match tool results).
- Offers: a new `checkOffer` tool (chat and voice) works out the discount itself; within the agent's limit it
  applies, above it a manager approves (handoff), and below the vehicle's new optional floor price
  (`Vehicle.floorPrice`, set by staff, never shown to the model or the customer) it is refused.
- Orpheus vocal tags: an allowlist of six, at most one per reply, never on numbers or disclosures, stripped
  from captions and transcripts; speech chunks under 200 characters.
- Live captions in the widget; the call's transcript is saved to the same conversation.
- ADR-0011. Design: `docs/superpowers/specs/2026-10-23-voice-agent-livekit-design.md`. Tests: payment and
  offer tools, spoken summaries, tag and number checks, the call and internal API (tenant isolation),
  Orpheus TTS with a fake fetch, Playwright for the Call button and floor price; noisy-room, interruption,
  counter-offer and rate-limit checks in `docs/voice-testing.md`.

---

## Phase 13 — Self-improving sales agent

Two learning pipelines around the existing agent, without replacing its RAG:

- **Memory learning**: conversation → candidate experience → redaction → human review → approved memory
  → Pinecone `tenant-{id}-sales-memory` (through an outbox worker) → retrieval.
- **Pattern learning**: signals → recurring patterns counted in SQL → hypotheses (Groq) → proposals →
  evaluation against the baseline → human-approved release.

Neither invents facts, changes prices, overrides sales policies or changes production on its own. Model
training is out of scope. Later stages:

- 13.2–13.3: the memory pipeline.
- 13.4–13.5: patterns and proposals.
- 13.6: release.

### Stage 13.1 — Baseline, instrumentation and learning signals

**Depends on:** 8.3, 9.2

- **Phase 0 audit:**
  - Record what a turn already traces, and close the gaps.
  - The assistant reply stores its `aiRunId`.
  - `ToolCall.trace` holds the chunk ids `searchKnowledge` retrieved, without changing what the model sees.
  - `GET /conversations/:id/messages/:messageId/trace` (`analytics:read`) returns the trace: prompt and
    model, events, tools, retrieval, feedback, outcomes and signals.
- **Schema:** `LearningSignal`, `MessageFeedback` and `ConversationOutcome`. Each row is unique by its
  source, so writes are idempotent.
- **Signals:** a fixed taxonomy (`LEARNING_CATEGORIES` and `LEARNING_SIGNAL_TYPES` in `@dealership/config`).
  Signals hold observed facts only; outcomes and staff opinions are separate rows.
- **Redaction:** `redactPersonalData` strips personal data from evidence and comments.
- **Worker:** the `learning-signals` queue rescans the last 48 hours every 15 minutes. It ingests outcomes
  from lead history and appointments, linked through the tool call that created the record, else the
  customer. It then derives signals with pure rules from events, failed tool calls, "not helpful" ratings,
  lost leads and no-shows.
- **Feedback:** "Helpful / Not helpful" under each assistant reply, with optional reasons and a comment.
  Routes: `PUT` and `DELETE /conversations/:id/messages/:messageId/feedback`, and
  `GET /conversations/:id/feedback`.
- **Review:** `GET /learning/signals` and `PATCH /learning/signals/:id` (confirm or dismiss) need
  `learning:review`, which only SUPER_ADMIN has.
- **Baseline suite:** fixed conversations replayed with a scripted model pin each turn's tools, events,
  prompt refs, guardrail result and handoff.
- ADR-0012.
- **Tests:**
  - redaction;
  - the rules;
  - the scan against PostgreSQL, run twice: nothing duplicated, and tool-call links beat customer links;
  - the API: feedback upsert, 404s, SUPER_ADMIN-only review, the trace;
  - the reply's `aiRunId` in the turn test;
  - the knowledge trace;
  - the baseline.
- **Not covered:** the LiveKit voice agent's tools and transcripts (see ADR-0012); the signal review page
  (arrives with the 13.2 review queue).

---

## Dependency overview

```
1.1 → 1.2 → 1.3 ─┐
          └→ 1.4 → 1.5 ─┴→ 1.6 → 1.7 → 1.8
1.8 → 2.1, 2.2 → 2.3
1.8 → 3.1 → 3.2 → 3.3, 3.4
(2.3 + 3.4) → 4.1 → 4.2 → 4.3
4.3 → 5.1 → 5.2
(5.2 + 9.1 + 12.1) → 5.3
4.3 → 6.1 → 6.2
4.3 + 3.4 → 7.1 → 8.1 → 8.2, 8.3 → 9.1 → 9.2
8.3 → 8.6; 8.3 → 8.5; (8.3 + 5.2 + 6.2 + 7.1) → 8.4
(gated) → 10.x
(8.6 + 6.2) → 11.1 → (gated) 11.2, 11.3, 11.4, 11.5; 11.1 → 11.6, 11.7
(4.3 + 8.6) → 12.1 → 12.2
(8.3 + 9.2) → 13.1 → 13.2 … 13.6
```

Phases 2 and 3 can run in parallel after Stage 1.8. Phases 5, 6, and 7 can run in parallel after Stage 4.3.
