# Architecture

How the platform is put together today, at the end of Phase 1. The target design is in [SPEC.md](SPEC.md)
and the build order is in [ROADMAP.md](ROADMAP.md). Decisions with long-term consequences are recorded as
[ADRs](adr/README.md).

## Components

```
Browser ──► apps/web (Next.js, :3000) ──/api/*──► apps/api (NestJS, :3001) ──► PostgreSQL
                                                         │
                                                         ├──► DealershipProvider ──► HubSpot (CRM) · Merlin (inventory) · Serti (DMS) · Mock
                                                         └──► Redis ◄── apps/worker (BullMQ, from Phase 3)
```

| Part                    | Responsibility                                                                                                                                                                                                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `apps/web`              | Staff dashboard. Client-rendered pages (TanStack Query) in `en` and `fr-CA` (next-intl). The browser only talks to `/api/*` on its own origin, which Next proxies to the API, so the API URL and CORS never reach the client. |
| `apps/api`              | Authentication, authorization, tenancy, business rules, and every database read and write (SPEC §2).                                                                                                                          |
| `apps/worker`           | Background jobs (BullMQ): knowledge indexing and embedding. Sync and follow-up queues arrive in later phases.                                                                                                                 |
| `packages/types`        | Plain TypeScript types shared across the API boundary: domain entities, request and response shapes, error codes.                                                                                                             |
| `packages/config`       | Runtime helpers used by more than one app: env validation, locales and formatting, the role → permission map.                                                                                                                 |
| `packages/database`     | Prisma schema, migrations, generated client, demo seed.                                                                                                                                                                       |
| `packages/integrations` | `DealershipProvider`, the mock provider, HubSpot, Merlin and Serti, and the database → domain mappers.                                                                                                                        |
| `packages/ai`           | Tenant-bound `VectorStore` (Pinecone, or local in-memory/file stores), embeddings, and the ingestion pipeline (parse, clean, detect language, chunk).                                                                         |

The dependency direction from SPEC §41 is kept: apps depend on packages, `integrations` depends on `database`,
and nothing depends on a vendor directly. The AI packages sit above `integrations` and call NestJS
services through typed tools, never the database or a vendor.

## A request, end to end

1. The browser calls `/api/vehicles?status=AVAILABLE` with `Authorization: Bearer <access token>`.
2. Next forwards it to `GET /vehicles` on the API.
3. Global guards run in order ([ADR-0003](adr/0003-tenant-context-and-rbac.md)):
   - `JwtAuthGuard` verifies the token and sets `request.principal`.
   - `PermissionsGuard` checks the route's `@RequirePermissions('inventory:read')` against the role and audits denials.
   - `TenantGuard` sets `request.tenant` from the principal. A SUPER_ADMIN must name a dealership with `X-Dealership-Id`.
4. The controller validates the query with zod and calls `VehiclesService.list(tenant.dealershipId, query)`.
5. The service queries Prisma with `dealershipId` in every `where`. Another dealership's record is `404`.
6. The response uses shared types (`Page<Vehicle>`). Errors are `{ code, message }`, and the web app translates `code`.

## Tenant isolation, in layers

1. **Token**: the dealership comes from the signed access token, never from request input (ADR-0003).
2. **Services**: every query filters on `dealershipId`, and providers are bound to one dealership (ADR-0002).
3. **Database**: composite foreign keys `(dealershipId, parentId)` reject cross-dealership references (ADR-0001).
4. **Tests**: each layer has tests that try to cross dealerships and expect `404` or a rejected write.

## Authentication

- Login with email and password (argon2id) returns a 15-minute JWT access token. A rotating refresh token is set
  as an httpOnly, `SameSite=Strict` cookie; only its hash is stored. Reusing a rotated token revokes the session family.
- The web app keeps the access token in memory only (Zustand) and restores the session from the cookie on reload.
- Failed logins are limited per IP and email (5 per 15 minutes). The counter is in memory and moves to Redis when the
  API is scaled out.
- Logins, logouts, refresh-token reuse, permission denials and super-admin access are written to `AuditLog`.

## Audit trail

- Every mutating route declares `@Audited(action, entity)`. `AuditInterceptor` writes one `AuditLog` row after
  each successful call, with the actor, dealership, entity ID and request body (keys that look like secrets are
  redacted). Auth routes are `@NotAudited` because `AuthService` writes more specific `auth.*` events.
- Leads also have a business-facing history, `LeadActivity` (created, status changed, assigned, vehicle changed,
  note), which the dashboard and agents can show. Status changes follow `LEAD_STATUS_TRANSITIONS`. Assigning a
  lead to someone else needs `leads:assign`.

## Dealership data

`Dealership.provider` and the dealership's `IntegrationConnection` rows select the implementations through
`DealershipProviderFactory`. A dealership still marked with a system no longer integrated (a legacy
`DataSource` value) gets an error, never mock data (ADR-0002).

The dashboard's paginated list endpoints read the local tables directly. These are the system of record
(SPEC §29) and the mirror of HubSpot. The provider interface is for operations that must
go through the DMS: AI tools and writes.

## Scheduling and booking

- Each dealership has opening hours per department (`DepartmentHours`; sales visits and test drives use SALES,
  service uses SERVICE) and booking rules per appointment type (`AppointmentTypeSettings`: length, capacity, step).
  Missing settings fall back to defaults (weekdays 9–5). Admins replace them with `PUT /scheduling/settings`.
- Availability and bookings go through the dealership provider. A booking is confirmed only after the provider
  stores it (SPEC §28).
- **No double-booking:** the mock provider checks capacity and inserts inside one transaction holding a Postgres
  advisory lock on `(dealership, appointment type)`. A test fires five simultaneous requests for a two-place slot
  and expects exactly two bookings. Without the lock it fails.
- Sales staff may book test drives (`test_drives:create`), only for available vehicles; other bookings, reschedules
  and cancellations need `appointments:manage`.

## Service

- `ServiceRequest` has its own lifecycle (`SERVICE_REQUEST_TRANSITIONS`: OPEN → IN_PROGRESS ⇄ AWAITING_CUSTOMER →
  COMPLETED; CANCELLED from any open state). It stores structured `symptoms` for the Service Agent (Phase 6).
  Requests live in the platform's database, because the provider interface has no service-request operations.
- Service history (`GET /service-history`) comes from the provider, per customer vehicle or merged across a
  customer's vehicles, newest first.

## Knowledge ingestion

```
POST /knowledge/sources/:id/documents ──► FileStorage (FILE_STORAGE_DIR/dealershipId/documentId/name)
        │ Document PENDING
        └──► knowledge-indexing queue ──► worker: parse, clean, detect language, chunk ──► DocumentChunk rows
                                              └──► embedding-generation queue ──► worker: embed ──► VectorStore
```

- Uploads accept PDF, DOCX, plain text and FAQ files up to 20 MB, checked by content (magic bytes), not just
  the extension. Too large is `413 FILE_TOO_LARGE`; anything else is `415 UNSUPPORTED_FILE`.
- Jobs carry only `{ dealershipId, documentId }`. The worker reloads the document scoped to that dealership,
  so a job can never index another tenant's file.
- Re-indexing an unchanged file (same content hash) is a no-op. Changing a document's title or language
  clears the hash and re-indexes it.
- Retries: indexing 3 attempts, embedding 5, with exponential backoff. Parse errors are permanent and mark the
  document `FAILED` at once. Otherwise it is marked `FAILED` after the last attempt. The source status is
  rolled up from its documents.
- Deleting a document or source removes its vectors first. If the vector store is unreachable the API answers
  `503 KNOWLEDGE_UNAVAILABLE` and keeps the rows, so nothing is left orphaned in Pinecone.
- Without Pinecone keys (development) the API and worker share a `FileVectorStore` under
  `FILE_STORAGE_DIR/_vectors`. Production refuses to start without `PINECONE_API_KEY`, `PINECONE_INDEX` and
  `OPENAI_API_KEY`.

### Website crawling

```
POST /knowledge/sources {type: WEBSITE} ──► website-crawl queue ◄── job scheduler (every N hours)
POST /knowledge/sources/:id/crawl ─────────┘        │
                                                   ▼
            worker: Playwright (Chromium) ──► crawlWebsite() ──► page text stored as an HTML document
                                                                   └──► knowledge-indexing queue (as above)
```

- The crawl logic (`packages/ai/src/rag/crawler`) does not depend on a browser: it gets pages through a
  `PageFetcher`. The worker's fetcher renders pages in headless Chromium, so client-side sites work.
- It stays on the allowed domains (the site's domain and its subdomains by default) and follows robots.txt,
  meta robots and `rel=canonical`. Each normalized URL is fetched once, duplicate content is dropped, and
  depth and page limits apply. It extracts the main content without menus, footers or cookie banners.
- Both languages: a page's language comes from `<html lang>`, and `hreflang` alternates are always crawled.
  A French page whose alternate is English is linked to it as its translation.
- Every crawl is a `CrawlRun` with page counts and up to 50 skipped or failed URLs with the reason.
  Unchanged pages (same text, title and language) are not re-indexed. A page that is gone is removed,
  vectors first, but only after a complete crawl. Pages that failed for a reason that may pass (timeouts,
  5xx) are kept.
- Re-crawls use a BullMQ job scheduler per source (`recrawlIntervalHours`, weekly by default, 0 = off).
  The first one runs one interval after creation. A manual crawl is deduplicated while one is queued, and
  the worker never runs two crawls of the same source at once.
- SSRF: every request the browser makes, including scripts and redirects, is checked against a host guard
  that refuses private, loopback and link-local addresses (`CRAWLER_ALLOW_PRIVATE_HOSTS` is for local
  tests only). Chromium resolves DNS itself, so a host that changes its answer between the check and the
  load is not fully covered. Run the worker without access to internal services in production.

### Retrieval

- `KnowledgeRetriever` (`packages/ai`) is a LangChain `BaseRetriever` built from one dealership's
  `VectorStore`. Its filters (document types, languages, `topK`, `minScore`) are fixed when it is built, so a
  query, or an LLM tool argument later, can't widen the search. It also drops any match whose `dealershipId`
  isn't the store's own.
- Retrieval is cross-lingual: no language filter by default, so a French question can use an English source
  (SPEC §46).
- `POST /knowledge/search` (`knowledge:manage`) runs the same retriever for the caller's dealership and returns
  chunks with scores and metadata. It is for checking what the agents would see. The body cannot name a
  dealership.

### Knowledge dashboard

- `/knowledge` lists sources with their status and counts. Admins (`knowledge:manage`) can also add sources and
  test questions against retrieval. `/knowledge/:id` shows a source's documents, an upload form (file sources),
  and crawl settings, _Crawl now_ and the crawl history (websites). Documents can be re-indexed or deleted, or
  have their language corrected.
- Pages poll every 3 s while a source is `PROCESSING` or a crawl is running, so statuses update without a reload.
- Uploads go through the web app's `/api` rewrite. `proxyClientMaxBodySize` (25 MB) is above the API's 20 MB
  limit, so the API itself answers `413 FILE_TOO_LARGE`. The form also refuses larger files before sending.

## AI runtime (Phase 4)

- **State**: `DealershipAgentState` (`packages/ai/src/agent/state.ts`) is SPEC §12 plus `locale`, as plain data.
  `dealershipId`, `conversationId` and `channel` are fixed for a run, and a node that changes them throws.
- **Checkpoints**: LangGraph's Postgres saver keeps graph state in its own `langgraph` schema, outside Prisma's
  tables. Thread ids are `dealershipId:conversationId` (`threadIdFor`), so tenants never share a thread.
- **Language** (ADR-0007): the conversation language is detected on the first message and follows the customer.
  Prompts are written in English with an explicit reply-language instruction, and are versioned and immutable.
- **Models** (ADR-0010): Groq is the only chat provider (`ChatGroq`), and the platform sets the models for
  every dealership through the environment; dealerships have no AI settings or keys of their own.
  `aiConfigFromEnv` (`@dealership/config/node`) reads `GROQ_API_KEY` and the models into an `AIConfig`,
  which the API provides as `AI_CONFIG` and the worker's follow-up drafter reads directly. Models come from
  a fixed catalog (`AI_MODEL_CATALOG`, `@dealership/config`): GPT-OSS 120B (default) and GPT-OSS 20B, both
  reasoning models called with low effort and room to reason beyond the reply.
  - Without `GROQ_API_KEY` the assistant can't answer (`AINotConfiguredError`): the customer gets a fixed
    reply and the conversation goes to staff. Voice calls are off (they also need LiveKit).
  - Single or multi model (`AI_MODEL_MODE`): `single` runs `AI_MODEL` for every agent; `multi` gives the
    router (`ORCHESTRATOR`), `SALES`, `SERVICE`, `RECEPTION` and `FOLLOW_UP` their own `AI_MODEL_<AGENT>`
    when set, else `AI_MODEL`. `AI_TEMPERATURE` and `AI_MAX_OUTPUT_TOKENS` apply to all. The turn passes
    `runtime.modelFor(agent)` and each node calls `modelOf(runtime, agent)`. The AIRun is attributed to the
    agent that answered and its model (`run.attribute`), recorded as `groq:<model>`.
  - Backup model (Stage 8.5): `AI_BACKUP_MODEL`. The turn wraps each agent's model in `FallbackChatModel`,
    which switches to the backup on 429, 5xx, timeouts or connection errors (`fallbackReason`), never on
    4xx validation errors or a refusal. `ModelCircuitBreaker` (per model, in memory per API process) opens
    after 3 consecutive failures and sends calls straight to the backup for 60 s; then the primary is tried
    again. Each switch is a `model.fallback` AgentEvent (`{ agent, reason, from, to }`), counted in
    `DailyMetric.modelFallbacks` and shown on AI Activity. A run that answered on the backup is attributed
    to the backup model.
  - Embeddings don't depend on the chat model, so vectors stay compatible:
    OpenAI `text-embedding-3-small` (1536 dimensions) or Pinecone's hosted `multilingual-e5-large`
    (1024), chosen by `EMBEDDINGS_PROVIDER` (default: OpenAI when it has a key, otherwise Pinecone).
    With Pinecone set up, the offline stand-in is never used. Switching provider means a new index.
- **Tools** (ADR-0005): typed definitions with zod input schemas. The model sees only the input schema;
  `ToolContext` carries the dealership. `ToolExecutor` refuses tenant arguments, validates before any
  service runs, times out, normalizes errors to codes and records a `ToolCall`. It counts failures toward
  handoff. Handlers call the `ToolServices` port, which `apps/api` implements with its Nest services.
- **Observability** (SPEC §31): `withAIRun` records an `AIRun` with status, latency, token usage (summed over
  every model call) and prompt version, plus `AgentEvent`s. The Prisma recorder redacts secret-looking keys
  in payloads with the same rule as the audit log.
- **Learning signals** (Stage 13.1, ADR-0012): each assistant reply stores its `aiRunId`, and `ToolCall.trace`
  holds what a tool used but the model wasn't shown (the chunks `searchKnowledge` retrieved).
  `GET /conversations/:id/messages/:messageId/trace` returns the whole trace: prompt and model, events, tools,
  retrieval, feedback, outcomes and signals.
  - Staff rate replies (`MessageFeedback`).
  - The worker's `learning-signals` scan reads CRM outcomes (`ConversationOutcome`) and turns events, failed
    tools, ratings and outcomes into `LearningSignal`s. It uses pure rules (`packages/ai/src/learning`) and
    unique keys, so rescans add nothing.
  - Evidence passes `redactSecrets` and `redactPersonalData`.
  - Only SUPER_ADMIN reviews signals (`learning:review`).

## Web chat

- A dealership's site embeds the web-chat widget with a **public widget key**. Admins get, rotate and restrict
  it through `GET`/`PATCH /chat/widget` and `POST /chat/widget/rotate` (`dealership:manage`). Optional
  `allowedOrigins` limit which websites can start chats. A disabled or unknown key looks the same (404).
- `POST /chat/sessions` (public) creates a `WEB_CHAT` conversation for the key's dealership. Its language is
  the page's or the dealership default, and the conversation then follows the customer (ADR-0007). It
  returns a session token, of which only a hash is stored. The visitor sends it as `X-Chat-Session` to
  `GET`/`POST /chat/messages`. A session reaches only its own conversation and expires a day after its
  last message. Visitors never see tool or system messages.
- **Rate limits** are Redis counters shared by all API instances: new sessions per IP per hour, and messages
  per session per minute and per day. These public endpoints are anonymous, so this is what stops abuse and
  runaway LLM cost.
- Staff read conversations through `GET /conversations` and `GET /conversations/:id` (`conversations:read`),
  scoped to their dealership. The detail includes tool messages, so staff can see what the agent did.
- The demo dealership's widget key is `wk_demo_rallye_nissan`.
- **Widget**: `apps/web/src/widget/widget.js` is plain JavaScript in a shadow root, so the host site's CSS
  can't break it. A dealership adds one script tag (`data-widget-key`, optional `data-api-url` and
  `data-locale`). It starts in the page or browser language, with an EN/FR switch, and keeps the
  conversation across reloads (sessionStorage). The demo page is `/en/chat-demo`. Assistant and staff
  messages render simple markdown (bold, lists, tables) as DOM nodes, never as HTML, once the reply is
  complete.
- **Call and customization** (Settings → Chat widget, `ChatWidget.mode`, `color`, `position`): visitors
  are offered chat only (`CHAT`), a choice between chat and a voice call (`ASK`, and the chat header has
  a Call button), or a call only (`CALL`). Calling needs LiveKit and the Groq key, so it can't be turned
  on without them. The widget loads `GET /chat/widget-config?key=` (public: name, mode, colour, side; 404
  when disabled), which falls back to `CHAT` without them, and stays a plain chat if that fails. Calls are
  English only for now: in French the widget offers chat.
- **Voice calls over LiveKit** (Stage 12.2, ADR-0011): the call is the chat's conversation.
  - The widget asks for the microphone, then `POST /chat/call` (chat session token). The API records a
    `VoiceCall`, opens a LiveKit room, dispatches the voice agent with only the call's id, and returns a
    token for that room. The widget loads `widget-livekit.min.js` only when calls are offered.
  - `apps/voice-agent` (LiveKit Agents): Groq Whisper, the Groq LLM (`AI_MODEL_VOICE`, else `AI_MODEL`)
    with the `agent.voice` prompt, and Orpheus. Voice interruption works: WebRTC's echo cancellation
    hears the agent's own audio.
  - The backend is the brain: every tool runs in the API (`/internal/voice/calls/:callId/tools/:name`,
    `VOICE_AGENT_SECRET`) with the call's dealership and conversation, and returns a spoken summary and a
    voice view (3 vehicles, no VINs or links). Saving contact details needs the caller's yes.
  - Before Orpheus says a sentence, the worker checks it: amounts and rates must come from this call's
    tool results, no promise of approval, a quoted payment ends with "That's an estimate, subject to
    credit approval". One allowed vocal tag per reply, never on numbers; captions and saved messages have
    none.
  - Captions stream to the widget as LiveKit text streams; each turn is saved to the conversation
    (`metadata.spoken`) and staff see it live. A handoff, the 20-minute limit or staff taking over ends
    the call after a goodbye.
- **Streaming** (`/chat/ws`, WebSocket): the visitor authenticates with its session token, under the same
  origin rules as `POST /chat/sessions`. Each message then gets `accepted`, live `status` events
  ("thinking", "checking…") and the reply as `reply.delta` chunks, then a final `reply`. The reply is only
  streamed **after the guardrails approve it**, so a draft that gets replaced is never shown. If the socket
  can't connect, the widget falls back to HTTP.
- **CORS** is open only on `/chat/sessions`, `/chat/messages` and `/chat/widget-config`, without
  credentials. Every other route
  stays same-origin.

## Conversation turns (orchestrator)

```
POST /chat/messages ─► ConversationTurnService ─► withAIRun ─► orchestrator graph (checkpointed per conversation)
   language ─► router ─┬─► salesRequirements ─► (salesKnowledge) ─► salesAgent ─┬─► guardrails ─► reply
                       ├─► serviceIntake ─► serviceAgent ──────────────────────┤
                       ├─► receptionTriage ─► (receptionLookup) ─► receptionAgent ┤
                       │        └─► sales / service graph (finance → sales), or handoff (a person)
                       └─► handoff ◄──────── requestHumanHandoff / system-of-record outage ┘
```

- **Language**: the conversation follows the customer (ADR-0007), and ambiguous messages keep the current
  language.
- **Router**:
  - A request for a person ("talk to a real person", "a salesperson", "parler à un vendeur") is recognized
    without the model. It goes to the agent already in the conversation (else reception) with
    `personRequested`, and that agent's prompt gets `handoff.person@v1`. The agent first gets a name and a
    phone or email (`updateLead`) if it doesn't have them. It then hands off, telling the customer who
    will reach out, how and roughly when, from the dealership's hours (`customerMessage`). That message
    replaces the fixed acknowledgement when it passes the guardrails.
  - A short follow-up in a sales or service conversation stays with that agent without asking the model.
    Follow-ups include a yes or no, a time or day, an email or a phone number, in English or French. This
    keeps "10 works, marie@example.com" with the agent that offered the time. A budget or payday answer
    ("$150 biweekly", "30k", "aux deux semaines") also stays. So do greetings and thanks, typos included
    ("Bonjuor"), and follow-ups on the same deal ("what about a sedan?", "options of lowering it", "et
    si…"), so a greeting mid-conversation is never answered by a context-free reception reply.
  - Otherwise the model classifies the message as SALES, SERVICE, RECEPTION, FINANCE or HANDOFF, using
    bilingual examples (`orchestrator.router@v2`).
  - FINANCE (payments, rates, approvals) goes to the sales agent, which structures payments itself and
    hands off only for a credit application, contract or legal question.
- **Sales** (Stage 5.1):
  - `salesRequirements` extracts what the customer wants (model, body style, budget, condition…) into
    `collectedInformation.vehicleInterest`, merged across turns, and classifies the message as an
    inventory, knowledge or mixed question.
  - `salesKnowledge` retrieves dealership documents only for knowledge questions (SPEC §25). An inventory
    question doesn't even get the `searchKnowledge` tool.
  - `salesAgent` (`agent.sales@v5`) runs the whole sale: discovery, a 1–2 vehicle recommendation,
    payment structuring, negotiation within the dealer's rules, and the close (a booked test drive,
    appraisal or finance appointment). It hands off only for the reasons in `requestHumanHandoff`,
    with its own summary for staff; never because of turn count or contact capture.
  - The inventory tools only return vehicles for sale unless asked otherwise, and mark each one with
    `availableNow`.
- **Sales actions** (Stage 5.2), in `SalesToolsService`, always for the conversation's dealership:
  - `findCustomer` only says whether a customer with that email or phone is on file. The person chatting
    is unverified, so nothing stored about the customer is ever read back.
  - `createLead` uses the conversation's customer, else the one with that contact, else a new customer.
    It then creates a WEB_CHAT lead, or updates the customer's open lead instead of duplicating it.
  - `updateLead` may only qualify a lead, change its vehicle or add a note. Winning or losing a lead is
    up to staff. Lead history records these changes with actor `AI`.
  - Booking takes two steps: `findAppointmentAvailability` (real slots, in the dealership's local time),
    then `createAppointment`. `createAppointment` needs `customerConfirmed: true` and a customer on file.
    Once booked, it moves the open lead through valid transitions to APPOINTMENT_SET.
  - `recordTradeIn` notes the trade-in details for the appraiser and returns no valuation.
  - The customer and lead that tools identify or create are kept in the run's `ToolContext`
    (`remember`), never supplied by the model. The customer is then saved on the conversation for later
    turns.
  - `updateLead` also saves the sales profile (budget or payment target, payday frequency, down, trade,
    self-reported credit, timeline, objections) as a lead note and in `collectedInformation.salesProfile`.
    With a name and contact and no lead yet, it creates the lead. It never ends the conversation.
- **Deal rules and payments** (`DealRules` table over `DEFAULT_DEAL_RULES`, `@dealership/config`):
  - Taxes, fees, allowed frequencies per product, terms, lease residuals, minimum down, minimum APR and
    maximum term per credit tier, term caps for older vehicles, discount limits and the manager threshold.
  - `getDealRules` shows them to the agent (not the discount limits or trade formula).
  - `calculatePayment` / `comparePaymentOptions` do all the math server-side and enforce the rules: a
    disallowed frequency, term, rate, down payment or price comes back `rejected` with what is allowed.
    Payments amortize per period at the frequency's own rate. Every quote is an estimate, OAC.
  - `applyDiscount` applies up to the agent's limit (the stricter of amount and percentage, never above
    the manager threshold), stored in the conversation so later quotes can't undercut it; above it,
    `needs_approval`, and the agent hands off with reason MANAGER_APPROVAL.
  - `estimateTrade` gives a range from comparable used inventory, labelled an estimate pending
    inspection; without comparables it offers an appraisal instead.
  - Taxes on finance are on price + fees − trade, and financed; on a lease, on each payment.
- **Closing the deal** (Stage 5.3, `ClosingToolsService`, Settings → Closing):
  - Quotes take `productIds` and `delivery`: protection products and the delivery fee are priced from the
    dealership's `ProtectionProduct` rows and `ClosingSettings`, financed and taxed like the price, and kept
    out of a lease's residual. `product: 'cash'` gives the all-in price and balance due.
  - `recordDeal` re-runs the same quote (the model's numbers are never stored), snapshots it in `Deal`
    (one `AGREED` per lead; a new one cancels the old) and walks the lead to `DEAL_AGREED` through
    `LeadWorkflowService` as the AI. Only staff move it to `WON`.
  - Credit application link: `requestCreditCheck` creates a `PENDING` `CreditCheckRequest` with the fixed
    consent statement (`@dealership/config`, en/fr-CA) for the agent to say word for word.
    `confirmCreditConsent` checks that the last saved assistant message said it, then classifies the
    customer's own words (`ToolContext.customerSaid`, set by the runtime, reserved from the model) with
    `classifyConsentReply`. Only a clear yes records consent (verbatim reply, chat or voice, time), writes
    the `creditCheck.consented` audit event and queues the link as a `requested` notification, which only
    an opt-out blocks. The URL never reaches the model. A guardrail blocks "I've sent the link" without it.
- **Service** (Stage 6.1):
  - `serviceIntake` collects the symptoms, warning lights, when it happens, since when and the vehicle into
    `collectedInformation.serviceIntake`, merged across turns. It also classifies the category (BRAKES,
    ENGINE…) and the urgency.
  - The urgency never goes down. Brakes, steering, smoke, overheating or a flashing warning light, in
    English or French, force SAFETY whatever the model said.
  - `serviceAgent` recommends an inspection. When the urgency is SAFETY it advises not to drive the
    vehicle, and it asks one clarifying question about up to two missing details.
- **Service actions** (Stage 6.2), in `ServiceToolsService` and `AppointmentToolsService`:
  - `createServiceRequest` stores the intake (category, urgency, symptoms, vehicle) with the conversation.
    It finds or creates the customer as `createLead` does, and updates the conversation's open request
    instead of duplicating it. It links the request to the vehicle on file when exactly one matches.
  - Service visits use the same two-step booking: `findAppointmentAvailability` with type SERVICE, then
    `createAppointment` with `customerConfirmed: true`. The visit is linked to the service request.
  - `getServiceHistory` needs `ToolContext.customerVerified`, which only a channel that proves identity
    sets. Web chat never does, so the agent offers a service advisor instead.
  - When a technician's judgment is needed (a diagnosis, a repair estimate, a safety worry), the agent
    hands off with reason `TECHNICIAN_REVIEW` to SERVICE, and the intake goes into the summary.
- **Diagnostics** (SPEC §15): `VehicleDiagnosticsProvider` (`getDiagnosticCodes`, `getVehicleData`) in
  `@dealership/integrations`, with a deterministic `MockVehicleDiagnosticsProvider`. No AI tool reads it
  yet: like service history, it will need a verified customer.
- **Reception** (Stage 7.1, SPEC §16 and §25):
  - `receptionTriage` decides what the message needs:
    - hours, location or contact details;
    - documents;
    - the sales or service graph, which takes over in the same turn;
    - finance, which goes to the sales agent;
    - a person, which goes to handoff.
  - If the model can't triage, bilingual patterns still catch hours and location questions.
  - `receptionLookup` loads the dealership's details and searches its documents for hours and location
    questions, and searches only the documents for policy questions.
  - `receptionAgent` answers from that reference material. It may still call the common tools.
- **Both kinds of agent node**:
  - Loop through up to 8 tool rounds via `ToolSession`. At the cap (`agent.tool_limit` event), pending
    calls are declined and one last call with no tools (`tool_choice: 'none'`) answers from what the
    tools already returned.
  - A failed tool call goes back to the model as its result. After two failures in a row the model is
    told so, and may hand off with `UNABLE_TO_ANSWER` and a summary; failures alone never hand off. An
    outage of the dealership's system of record (Merlin, Serti, HubSpot) still hands off at once.
  - Review each final draft against the guardrails before it is sent. A draft that breaks a rule is
    returned to the model with the reason ("[Automatic check, not from the customer] …"), up to twice
    (`guardrail.corrected` event), so a fixable mistake (a self-computed saving, an unquoted payment)
    gets a correct answer in the same turn instead of the fallback.
  - See and may call only their own tools (`AGENT_TOOLS`); any other tool is refused as `UNKNOWN_TOOL`.
  - Go to handoff on a successful `requestHumanHandoff`.
  - Search inventory without dead ends: no match returns `suggestions` from relaxed filters (price, year
    and mileage first, then model, trim and features, then the body style alone) and says what was
    relaxed.
- **Guardrails** (SPEC §28) replace the reply with a fixed bilingual fallback (the agent's corrections
  having failed, or no answer at all: `EMPTY_REPLY`) when it:
  - states a price that no tool result in the conversation contains (the customer's own numbers, such as
    their budget, may be repeated);
  - states a rate (a % about APR, rate or interest) that no tool returned;
  - claims stock without an inventory tool result that returned an available vehicle (saying a vehicle
    is _not_ in stock is allowed);
  - calls a vehicle the tools returned as sold, reserved or unavailable "available";
  - says something was booked without a successful `createAppointment`, or saved or confirmed without a
    successful action tool;
  - repeats the system prompt;
  - (service only) states a diagnosis as fact: "your pads are worn", "le problème vient de…". A sentence
    that hedges before the claim ("could mean", "pourrait indiquer") is allowed. The fallback recommends
    an inspection instead.

  The violation and its detail (the rule and the text that tripped it) are stored on the message, as a
  `guardrail.blocked` `AgentEvent`, and in the API log (`Fallback reply in conversation …`). A reply that
  states quoted payments without "OAC" and a rate gets **one** disclosure line for all of them, in the
  customer's language, with identical terms merged (APR, term, frequency, down, taxes, OAC).

- **Quotes**: `calculatePayment` returns `totalOfPayments` (payment × number of payments, not a price)
  and `totalCostOfBorrowing` separately, and its disclosure is in the conversation's language.
- **Turns** of one conversation run one at a time (a per-conversation queue in
  `ConversationTurnService`), so a message sent while the previous one is answered never gets that
  answer, or a stale one.

- **Handoff** (SPEC §27): the agent's `customerMessage` or a fixed acknowledgement in the customer's
  language, plus a structured
  `HandoffSummary` (reason, department, intent, information collected, tools and results). The
  summary includes the customer's language (`customerLocale`). The agent's own note is used when the
  customer writes in the staff language; otherwise the conversation summary is written in the assigned
  staff member's language, else the dealership default,
  and the transcript stays as written. The conversation becomes `AWAITING_HUMAN`, and the assistant stays
  quiet until it is handed back.
- **Handoff inbox** (Stage 8.1), at Dashboard → Conversations:
  - **Statuses:** `ACTIVE` (the assistant answers), `AWAITING_HUMAN` (needs a person), `HUMAN_ACTIVE`
    (staff have it and the assistant stays quiet) and `CLOSED`.
  - **Staff actions:**
    - take over;
    - reply (`HUMAN_AGENT` message), which also takes the conversation over;
    - assign to active staff of the same dealership;
    - hand back;
    - close.
      Each is audited.
  - **Hand-back:** first appends what the customer and staff said meanwhile to the assistant's
    checkpointed memory, so it continues the same conversation.
  - **Live updates:** `ConversationEventsService` publishes `message.created` and `conversation.updated`
    on a per-dealership Redis channel, so every API instance can forward them.
    - `/staff/ws` authenticates with the staff access token and forwards that dealership's events. It
      closes when the token expires, and the dashboard reconnects with a refreshed one. While it is down,
      pages poll every 5 s.
    - `/chat/ws` forwards staff replies to the customer's widget, for its own conversation only.
- **No model** (no provider key) or a model failure: a fixed "our team will get back to you" reply, and the
  conversation goes to staff with reason `AI_UNAVAILABLE`. The failed run is recorded.
- **Scenario tests** (`packages/ai/src/orchestrator/scenarios.test.ts`) use a scripted model, so every
  scenario is deterministic. Each runs in English and French, plus a mid-conversation language switch.

## Analytics, AI Activity and settings (Stage 8.3)

- **Daily metrics:** the `analytics` queue runs every 15 minutes, as a BullMQ job scheduler set up by the
  worker. For every dealership it rewrites today's and yesterday's `DailyMetric` row, in the dealership's
  own time zone, with `computeDailyMetrics` (`@dealership/database`). Each row counts:
  - conversations and handoffs;
  - assistant runs, failures, tokens and average latency;
  - guardrail blocks;
  - leads, and how many the assistant created;
  - appointments.
- **`GET /analytics/overview?days=N`** (`analytics:read`):
  - live counts: active conversations, handoffs waiting, conversations with staff, new leads, upcoming
    appointments;
  - one row per day, from `DailyMetric`; today, and any day the queue hasn't reached, is computed live;
  - totals for the period, with latency weighted by runs.

  It feeds the dashboard home and AI Activity.

- **AI Activity:** `GET /ai/runs` and `GET /ai/runs/:id` show each run with its graph events and its
  tool calls (arguments and results are stored redacted).
- **Settings → Users:**
  - Admins (`users:manage`) add staff with a first password, change roles and deactivate accounts.
  - Deactivating revokes the account's refresh tokens.
  - Admins can't change their own role or deactivate themselves, and super admins aren't managed
    here.
- **Settings → Escalation:** each department (sales, service, finance, reception) can have a staff
  member. A handoff to that department is assigned to them if they are still active and can read
  conversations. Otherwise it waits unassigned in the inbox.
- **Settings → Integrations:** the dealership's CRM, inventory and DMS (see below).

## Languages

`en` and `fr-CA` everywhere (SPEC §46): URL prefixes `/en` and `/fr`, message catalogs with a key-parity test,
locale stored on users, customers, conversations and documents, CAD and date formatting in the dealership's
time zone, and API errors as codes rather than English text.

## Testing

| Layer       | Tool                             | Notes                                                                                                                                 |
| ----------- | -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Unit        | Vitest                           | Pure logic: permissions, slot availability, formatting, seed builder, login limiter.                                                  |
| Integration | Vitest + real PostgreSQL / Redis | API through HTTP (supertest) with real guards. Providers and schema run inside rolled-back transactions or clean up after themselves. |
| End-to-end  | Playwright                       | The SPEC §44 journey in English and French against a seeded database.                                                                 |

`pnpm test` runs unit and integration tests. `pnpm test:e2e` needs `pnpm db:seed` and running servers
(it reuses `pnpm dev`, or starts the built apps in CI).

## Notifications and consent (Stage 9.1)

- `NotificationProvider` (SPEC §35): `MockNotificationProvider` records messages and sends nothing.
  `TwilioNotificationProvider` sends SMS through Twilio's Messages API when `TWILIO_ACCOUNT_SID` and
  `TWILIO_AUTH_TOKEN` are set. The worker picks the provider.
- Every message is a `Notification` row, unique per `(dealershipId, idempotencyKey)`.
  `NotificationsService.enqueue` stores it once and queues a `notifications` job whose id is the
  notification's id, so a repeated trigger sends one message.
- The worker runs `deliverNotification` on each attempt, which applies the policy (`decideDelivery`,
  `@dealership/config`):
  - consent: no row, `REVOKED`, or lapsed `IMPLIED` consent blocks the message;
  - at most 3 messages per customer per channel per rolling day;
  - SMS queued during quiet hours (21:00–09:00 dealership time) is delayed until 9:00.
  - Provider errors retry with backoff. After the last attempt the message is `FAILED`. Settled
    messages are never sent again.
- `CustomerConsent` stores consent per customer and channel (CASL):
  - `EXPRESS` (staff record it, or the customer texts START);
  - `IMPLIED` (an inquiry, valid for 6 months, never overriding an opt-out);
  - `REVOKED`.
- Staff manage it at `/customers/:id/consent`.
- Replies to a dealership's `smsNumber` come in at `POST /notifications/inbound/sms`.
  - The route is public. It checks Twilio's `X-Twilio-Signature` (against `PUBLIC_API_URL`), or
    `X-Inbound-Secret` when Twilio isn't configured, and it is off when neither is set.
  - STOP, UNSUBSCRIBE, ARRÊT/ARRET and similar opt the sender out at that dealership only. START
    restores consent. Each change is audited.

## Follow-ups (Stage 9.2, ADR-0006)

- **Rules:** `FollowUpRule` (per dealership and trigger) is managed in Settings → Follow-ups
  (`/follow-ups/rules`, `dealership:manage`). Every rule is off by default. Each rule sets a delay,
  the maximum number of attempts, a channel, assistant wording, and optional custom templates for
  EN/FR. The defaults are in `@dealership/config` and exist in both languages.
- **Triggers:**
  - `NEW_LEAD`: `LeadWorkflowService.create`.
  - `TEST_DRIVE_COMPLETED`: a test drive's outcome is recorded as completed.
  - `QUOTE_REQUESTED`: `createLead` with `wantsQuote`.
  - `NO_RESPONSE`: the assistant spoke last and the customer went silent.
  - `APPOINTMENT_REMINDER`: `delayMinutes` before a booked appointment.
- **Scans and attempts:**
  - The last two triggers come from scans every 15 minutes, on the `follow-up` and
    `appointment-reminders` queues.
  - Each attempt is a `FollowUp` row, unique per trigger, subject and attempt.
  - `runFollowUp` checks the rule, the subject's relevance and the template, then queues a
    notification (Stage 9.1 decides delivery). It schedules the next attempt while the subject stays
    relevant.
  - Scans also re-queue any due attempt whose delayed job was lost.
- **Consent from chat:** a lead from the chat records implied consent (CASL, 6 months) for the
  channels the customer gave.
- **Wording:** `draftFollowUp` (`follow-up.draft@v1`) personalizes the rendered template with the
  dealership's `FOLLOW_UP` model and keys. An unsafe draft falls back to the template.

## CRM, inventory and DMS integrations (Stage 11.1)

- **Three systems per dealership, and only these:** HubSpot (CRM: customers, leads), Merlin (inventory:
  vehicles for sale, read live) and Serti (DMS: appointments, service history), or the built-in mock
  for any of them. `DealershipProvider` is `CrmProvider` + `InventoryProvider` + `DmsProvider`;
  `DealershipProviderFactory` composes the dealership's three choices with `composeDealershipProvider`,
  which refuses providers bound to different dealerships.
  - Each side's choice is an `IntegrationConnection` row. Without one, the dealership's original
    `provider` applies.
  - Systems no longer integrated (Keyloop, Salesforce, VinSolutions, Elead, DealerSocket, CDK,
    Reynolds, PBS, Dealertrack) stay in the `DataSource` enum as legacy values, so existing rows remain
    valid; they can't be picked, and a dealership still on one gets `UNAVAILABLE`.
- **Merlin and Serti are simulated with test data** until their API documentation and access exist
  (`simulated: true` in `INTEGRATION_PROVIDERS`, labelled in Settings). Only their clients change for
  the real APIs; the providers, mappers and tests stay.
  - `SimulatedMerlinClient` serves 27 test vehicles (`merlin/fixtures/inventory.json`) with
    server-side filters. `MerlinInventoryProvider` maps them live (no local copy, no sync). Vehicle
    ids are `mrl_<dealershipId>_<stock number>`.
  - A lead or appointment may only point at a local vehicle row, so `composeDealershipProvider` calls
    `ensureReference` first: Merlin then keeps a current copy of that one vehicle (`source MERLIN`,
    `externalId` = stock number), with the same id. Only referenced vehicles are stored.
  - `SimulatedSertiClient` gives every VIN the same two to five past repair orders.
    `SertiDmsProvider` reads service history from it by the customer vehicle's VIN, pushes service
    appointments to it (keyed by our appointment id; ours is cancelled if Serti refuses), and keeps the
    calendar, open slots and test drives in the dealership's own scheduling.
  - Either client failing is `UNAVAILABLE` (shown on Test connection, and the assistant hands off).
- **Settings → Integrations** (`/integrations`, `dealership:manage`, audited with credentials
  redacted):
  - pick a system per side and enter its credentials;
  - credentials are sealed with `SecretBox`, bound to dealership, side and system (ADR-0008), and only
    the names of the saved fields come back;
  - **Test connection** calls the provider's `testConnection`; the status and the last error are
    stored and shown.
- **Sync** (`crm-sync` for the CRM, `inventory-sync` for the inventory, hourly; Merlin is read live
  and has no sync source):
  - `runSync` pulls pages from a provider's `syncCustomers`/`syncInventory` within its rate limit
    (`RateLimiter`, `PROVIDER_RATE_LIMITS`);
  - records are matched by `(dealershipId, source, externalId)`, else by email/phone or VIN the first
    time, so nothing is imported twice;
  - the system of record's fields win;
  - the cursor is saved per page, so a failed sync resumes, and the error is shown on the connection.
  - The mock is the local database and needs no sync.
- **Contract suite:** `CRM_CONTRACT`, `INVENTORY_CONTRACT` and `DMS_CONTRACT` (`@dealership/integrations`)
  are framework-free cases every provider must pass. The mock runs them in
  `apps/api/test/integrations.test.ts`; Merlin and Serti in `dealership-provider.factory.test.ts`.
- **Outages:** a provider `UNAVAILABLE`/`NOT_IMPLEMENTED` error becomes the tool code `UNAVAILABLE`
  with an immediate handoff (`ToolExecutor` `mapError`), so the assistant never answers from
  anything else.

## ADF/XML lead delivery (Stage 11.6)

- **Delivery:** with `Dealership.adfLeadEmail` set (Settings → Integrations →
  `PUT /integrations/lead-delivery`), `LeadDeliveryService` emails every lead the assistant creates
  (`status="new"`) or updates (`status="resend"`) to the CRM as ADF 1.0. It works with almost any
  dealer CRM, with no partner program.
  - It is delivery-only: lookups still use the dealership's CRM provider.
- **Format:** `buildAdfLead` (`@dealership/integrations`) escapes every value, keeps UTF-8 accents, and
  states the customer's preferred language in the comments.
  - `validateAdf` checks the XML is well-formed and that the prospect has what ADF 1.0 requires. An
    invalid document is logged and never sent.
- **Queue:** messages go through the `notifications` queue as internal email (`Notification.internal`).
  - Customer consent, quiet hours and limits don't apply to the dealership's own CRM.
  - Retries apply. The idempotency key hashes the content, so the same lead information is sent once.
  - The XML is the body and also `lead.xml`.
  - The worker sends email through SMTP (`SMTP_URL`, `SmtpEmailProvider`) or the mock.

## HubSpot (Stage 11.7)

- **Client:** `HubSpotClient` (private-app token, CRM v3) implements `RemoteCrmClient`: contact lookup,
  deal create/update, notes, and contact pages for the sync.
  - It goes through `crmRequest`, which keeps the rate limit and retries once on 429/5xx or a network
    error.
  - Errors map to provider errors: 401/403 and outages are `UNAVAILABLE` (the assistant hands off), a
    rejected write is `CONFLICT`, 404 is `NOT_FOUND`.
- **Mirroring:** `MirroredCrmProvider` puts HubSpot behind the CRM interface while leads, activities and
  follow-ups stay in the local database.
  - Lookups ask HubSpot first and import what it knows (`upsertSyncedCustomer`, so the system of record
    wins).
  - A new lead is created in HubSpot first (contact found or created, then a deal), then locally, and
    mapped (`dataSource` + `externalId`). A HubSpot outage creates nothing locally.
  - Status changes and notes are pushed to the mapped record.
- **Field mapping:** per dealership, in `IntegrationConnection.fieldMapping`, set from Settings →
  Integrations: deal stages per lead status, a vehicle custom field and the pipeline. Names are
  restricted to safe characters.
- **Sync:** the worker syncs HubSpot contacts hourly through `runSync`.
- **Tests:** contract tests and client tests run against recorded responses (`HUBSPOT_FIXTURES`,
  `replayFetch`); this environment can't reach the live API.
