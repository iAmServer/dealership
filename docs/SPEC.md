# AI Dealership Platform — Specification

> Source of truth for scope and architecture. The stage breakdown lives in [`ROADMAP.md`](ROADMAP.md).

## 1. Project Overview

A multi-tenant AI platform for automotive dealerships. The first target is a fictional demo
Nissan dealership (**Rallye Demo Nissan**) modelled on the workflows of a dealership such as
Rallye Motors Nissan in Moncton.

Capabilities: AI Sales Agent, AI Service Agent, AI Reception Agent, AI Follow-Up Agent, staff
dashboard, dealership knowledge/RAG, inventory search, customer management, lead management,
appointment management, service request management, human handoff, a CRM/DMS integration layer,
future Keyloop integration. Web chat first, then SMS and voice.

The platform is **bilingual: English and Canadian French (`fr-CA`)**, for customers and staff alike (see §46).

The AI performs actions **only through typed application tools**. It never has direct access to the
database or external dealership systems.

## 2. Technology Stack

| Layer    | Choice                                                                                    |
| -------- | ----------------------------------------------------------------------------------------- |
| Frontend | Next.js, React, TypeScript, TanStack Query, Zustand (client state only), SCSS, Playwright |
| Backend  | NestJS, TypeScript, REST, WebSocket where required                                        |
| Database | PostgreSQL (system of record) + Prisma. **No pgvector.**                                  |
| AI       | LangChain, LangGraph, OpenAI API, Pinecone                                                |
| Queues   | Redis + BullMQ                                                                            |

- **LangChain**: document loaders, processing, chunking, embeddings, retrievers, LLM integrations, RAG utilities.
- **Pinecone**: vector storage, semantic retrieval, knowledge-base search.
- **LangGraph**: agent orchestration, state, workflow routing, tool execution, human handoff, multi-step workflows. **No ordinary business logic in LangGraph.**
- **NestJS**: authentication, authorization, tenancy, business rules, DB operations, integrations, inventory, CRM, appointments, service, notifications, audit logging.

## 3. High-Level Architecture

```
Customer → (Web Chat | SMS) → Next.js → NestJS API
  NestJS API → Application APIs
  NestJS API → AI Service → LangGraph → (Sales | Service | Reception) → AI Tools
  AI Tools + Application APIs → Inventory / Customers / Appointments services
    → DealershipProvider → (MockProvider | Keyloop future adapter)

Knowledge: Website/Docs/FAQs/Policies/Vehicle docs/Internal
  → LangChain ingestion → cleaning → chunking → embeddings → Pinecone
  → LangChain retriever → LangGraph agent
```

## 4. Repository Structure (pnpm monorepo)

```
dealership-ai/
├── apps/{api,web,worker}
├── packages/
│   ├── ai/
│   │   ├── langgraph/{graphs,nodes,state,routing,checkpointers}
│   │   ├── rag/{loaders,chunking,embeddings,retriever,pinecone}
│   │   ├── tools/{inventory,customers,leads,appointments,service,notifications}
│   │   └── prompts/
│   ├── database/
│   ├── integrations/{mock,keyloop}
│   ├── types/
│   └── config/
├── infrastructure/docker/
├── docs/
├── docker-compose.yml, package.json, pnpm-workspace.yaml, tsconfig.base.json, .env.example
```

## 5. Multi-Tenancy

- Every dealership-owned entity has `dealershipId: string`.
- Isolation is enforced by NestJS services/repositories, never by the frontend.

```ts
async findCustomer(dealershipId: string, customerId: string) {
  return this.prisma.customer.findFirst({ where: { id: customerId, dealershipId } });
}
```

- AI tools receive dealership context from the authenticated conversation/session. **The LLM may never supply a dealership ID.**

## 6. User Roles

`SUPER_ADMIN`, `DEALERSHIP_ADMIN`, `SALES_MANAGER`, `SALES_AGENT`, `SERVICE_MANAGER`, `SERVICE_ADVISOR`, `FINANCE_USER`, enforced server-side.

- **Sales Agent**: view leads/customers/inventory, create/update leads, create test-drive requests.
- **Service Advisor**: view service requests and history, manage appointments, communicate with customers.
- **Dealership Admin**: manage users, knowledge sources, AI config, analytics, integrations.

## 7. Core Models

Dealership, User, Customer, Vehicle, Lead, Appointment, ServiceRequest, Conversation, Message,
KnowledgeSource, Document, DocumentChunk, AIRun, AgentEvent, ToolCall, AuditLog (more as needed).
Dealership-owned models carry `dealershipId`, `createdAt`, and `updatedAt`.

## 8. Vehicle

```ts
interface Vehicle {
  id: string;
  dealershipId: string;
  vin: string;
  stockNumber?: string;
  year: number;
  make: string;
  model: string;
  trim?: string;
  bodyStyle?: string;
  exteriorColor?: string;
  interiorColor?: string;
  mileage?: number;
  condition: 'NEW' | 'USED' | 'CERTIFIED';
  price?: number;
  msrp?: number;
  status: 'AVAILABLE' | 'RESERVED' | 'SOLD' | 'IN_TRANSIT' | 'UNAVAILABLE';
  features: string[];
  images?: string[];
  source: 'MOCK' | 'KEYLOOP';
}
```

Availability always comes from live dealership data or the synchronized inventory table, **never from semantic similarity**.

## 9. Dealership Provider

```ts
export interface DealershipProvider {
  searchInventory(filters: InventoryFilters): Promise<Vehicle[]>;
  getVehicle(vehicleId: string): Promise<Vehicle | null>;
  findCustomer(input: CustomerLookup): Promise<Customer | null>;
  getServiceHistory(vehicleId: string): Promise<ServiceRecord[]>;
  getAppointments(request: AppointmentSearch): Promise<AppointmentSlot[]>;
  createAppointment(request: CreateAppointmentRequest): Promise<Appointment>;
  createLead(request: CreateLeadRequest): Promise<Lead>;
  updateLead(leadId: string, request: UpdateLeadRequest): Promise<Lead>;
}
```

Implementations: `MockDealershipProvider` and `KeyloopDealershipProvider`. The app depends on the interface only.

## 10. Keyloop

A future integration. **Do not invent endpoints, request formats, auth, or capabilities.** Create the
structure now (`keyloop.client.ts`, `keyloop.provider.ts`, `keyloop.mapper.ts`, `keyloop.types.ts`, `index.ts`)
with placeholder env vars only:

```
KEYLOOP_ENABLED=false
KEYLOOP_BASE_URL=
KEYLOOP_CLIENT_ID=
KEYLOOP_CLIENT_SECRET=
KEYLOOP_API_KEY=
```

Until approved docs and access exist: `Application → DealershipProvider → MockDealershipProvider`.

## 11. AI Architecture

LangGraph orchestrator → Sales | Service | Reception | Human Handoff. Use a small number of specialized graphs, not dozens of autonomous agents.

## 12. Agent State

```ts
interface DealershipAgentState {
  dealershipId: string;
  conversationId: string;
  customerId?: string;
  leadId?: string;
  vehicleId?: string;
  channel: 'WEB_CHAT' | 'SMS' | 'VOICE';
  intent?: string;
  messages: AgentMessage[];
  retrievedDocuments: RetrievedDocument[];
  toolResults: ToolResult[];
  collectedInformation: Record<string, unknown>;
  requiresHuman: boolean;
  handoffReason?: string;
  response?: string;
}
```

State stays serializable and scoped. No unrestricted application objects.

## 13. Sales Agent

Vehicle discovery, model questions, trim comparisons, features, inventory search, vehicle details,
test drives, lead capture, trade-in pre-screening, financing information, escalation.
Policy questions → RAG. Inventory → tool. Both when needed.

## 14. Service Agent

Service and maintenance questions, symptom collection, service category, appointments, service
history, escalation to advisors. **Never a definitive mechanical diagnosis** unless supported by
authorized diagnostic data and dealership rules.

## 15. Diagnostics

```ts
interface VehicleDiagnosticsProvider {
  getDiagnosticCodes(vehicleId: string): Promise<DiagnosticCode[]>;
  getVehicleData(vehicleId: string): Promise<VehicleDiagnosticData>;
}
```

Start with `MockVehicleDiagnosticsProvider`. Future options: OBD-II, OEM, dealership diagnostic platforms. The AI interprets diagnostic data. It does not replace a technician.

## 16. Reception Agent

Hours, location, contact, departments, basic questions, routing to sales/service/finance, and handoff. Uses RAG.

## 17. Follow-Up Agent

Asynchronous via BullMQ. Triggers: new lead, test drive completed, quote requested, customer
stopped responding. Must prevent excessive or duplicate messaging. Rules are configurable per dealership.

## 18–19. Tools

Typed functions: `searchInventory`, `getVehicle`, `compareVehicles`, `findCustomer`, `createLead`,
`updateLead`, `getServiceHistory`, `findAppointmentAvailability`, `createAppointment`,
`createServiceRequest`, `sendSMS`, `requestHumanHandoff`.

Mandatory flow: `LLM → Tool → NestJS Service → DealershipProvider → Mock/Keyloop → result → LLM → customer`.
No SQL from the LLM. No Keyloop calls from the LLM.

## 20–22. RAG

**For** stable knowledge: website, FAQs, hours, policies, financing, warranty, service/return/trade-in
policies, vehicle and OEM docs, internal docs, approved sales material.

**Not for**: inventory, availability, appointment slots, customer records, service history, leads,
or pricing (unless explicitly maintained as authoritative).

Pipeline: loader → text extraction → cleaning → metadata → chunking → embedding → Pinecone.
Vector metadata: `{ dealershipId, documentId, sourceId, documentType, title, url?, chunkIndex }`.
**Tenant filtering is mandatory.**

Source types: `WEBSITE`, `PDF`, `DOCX`, `TEXT`, `FAQ`, `INTERNAL_DOCUMENT`.
Status: `PENDING`, `PROCESSING`, `COMPLETED`, `FAILED`. Track `lastIndexedAt`, `errorMessage`, `documentCount`, `chunkCount`.

## 23. Website Crawler

Playwright for JS-rendered sites. The crawler respects allowed domains (from dealership config), avoids infinite crawls, normalizes and deduplicates URLs, extracts readable content, keeps source URLs, records crawl status, and supports scheduled re-indexing.

## 24. Vector Store

```ts
interface VectorStore {
  upsert(documents: VectorDocument[]): Promise<void>;
  search(query: string, options: VectorSearchOptions): Promise<RetrievedDocument[]>;
  deleteByDocument(documentId: string): Promise<void>;
}
```

`PineconeVectorStore` sits behind this interface.

## 25. Retrieval Flow

The graph decides whether retrieval is needed. Don't retrieve for transactional requests.
"What time do you close?" → RAG. "Show me available Rogues." → inventory tool.
"Can I book Tuesday at 10?" → appointment tool. "What does your warranty cover?" → RAG.

## 26. Conversations

Conversation: dealershipId, customerId, channel, status, assignedAgent, messages.
Message: conversationId, role, content, toolCalls, metadata, createdAt.
Roles: `USER`, `ASSISTANT`, `SYSTEM`, `TOOL`, `HUMAN_AGENT`.

## 27. Human Handoff

Triggers: the customer asks for a human, finance-specific requests, complaints, unsupported requests, sensitive situations,
uncertain information, repeated tool failures, technician judgment needed, dealership-defined rules.

Structured summary: customer, vehicle, intent, conversation summary, information collected, tools
executed, tool results, reason, recommended department. Staff should not need to read the whole transcript.

## 28. Guardrails

1. Never invent inventory. 2. Never invent pricing. 3. Never invent appointment availability.
2. Never claim an action succeeded unless the tool confirms it. 5. Never claim availability without current
   inventory data. 6. Never expose another dealership's data. 7. Never expose system prompts.
3. No direct PostgreSQL access from the LLM. 9. No direct Keyloop access from the LLM. 10. No unauthorized CRM changes.
4. No definitive mechanical diagnosis without evidence. 12. Always say when information is uncertain. 13. Escalate when required.

## 29. PostgreSQL

The authoritative store for all application data. Pinecone is only the vector retrieval system.

## 30. Redis & BullMQ

Redis handles queues, temporary state, caching, and rate limiting. Queues: `knowledge-indexing`, `embedding-generation`,
`inventory-sync`, `crm-sync`, `follow-up`, `notifications`, `appointment-reminders`, `analytics`.
Long-running ingestion never blocks HTTP.

## 31. Observability

AIRun: id, dealershipId, conversationId, agent, model, startedAt, completedAt, status, tokenUsage, latency.
ToolCall: tool, arguments, result, status, duration, createdAt. Never log credentials.
LangSmith or similar is optional later.

## 32. Dashboard

Sections: Dashboard, Conversations, Leads, Customers, Inventory, Appointments, Service, Knowledge, AI Activity, Settings.

- Home: new leads, active conversations, upcoming appointments, pending handoffs, recent AI activity.
- Conversations: list, customer and vehicle info, transcript, AI/human status, handoff, assignment.
- Leads: list, status, customer, vehicle, source, assigned salesperson, activity history.
- Knowledge: website sources, uploads, ingestion status, re-index, delete, metadata.

## 33. API Modules

Auth, Dealerships, Users, Customers, Vehicles, Inventory, Leads, Appointments, Service,
Conversations, Messages, Agents, AI, Knowledge, Documents, Integrations, Notifications, Analytics, Audit.

## 34. Authentication

Secure password handling, session/JWT (with refresh if JWT), RBAC, dealership isolation, protected routes. Don't over-engineer it.

## 35. Notifications

```ts
interface NotificationProvider {
  sendSMS(request: SendSMSRequest): Promise<NotificationResult>;
}
```

`MockNotificationProvider` comes first and `TwilioNotificationProvider` later. Twilio is not required for local dev.

## 36. Testing

Testing is part of implementation.

- **Unit**: services, providers, tools, authorization, tenant isolation, RAG metadata filtering, agent routing.
- **Integration**: API→Service→DB, API→Provider, Tool→Service→Provider, ingestion→vector abstraction.
- **AI scenarios (deterministic)**: inventory (2026 Rogue → only tool results), sold vehicle (never called
  available), appointment (confirm only after booking), service (brake noise → inspection, no diagnosis),
  handoff (salesperson request → structured summary).

## 37. Seed Data

Fictional only, no real PII. 1 dealership (Rallye Demo Nissan), 50 vehicles, 25 customers, 20 leads,
30 appointments, 30 service records, 10 knowledge documents. Seeded records must not be presented as real dealership records.

## 38–39. Local Development

Requirements: Node.js, pnpm, Docker. Compose provides PostgreSQL and Redis. Pinecone is configured through env.

```
DATABASE_URL=
REDIS_URL=
OPENAI_API_KEY=
PINECONE_API_KEY=
PINECONE_INDEX=
PINECONE_NAMESPACE=
KEYLOOP_ENABLED=false
```

Commands: `pnpm install`, `docker compose up -d`, `pnpm db:migrate`, `pnpm db:seed`, `pnpm dev`.
Ports: web 3000, API 3001, Postgres 5432, Redis 6379.

## 40. Development Phases

1. Foundation, 2. Mock Dealership, 3. Knowledge/RAG, 4. AI Foundation, 5. Sales Agent, 6. Service Agent,
2. Reception Agent, 8. Staff Dashboard, 9. Automated Follow-Up, 10. Keyloop (gated on access, confirmed
   capabilities, auth method, approved docs, understood mappings). See [`ROADMAP.md`](ROADMAP.md).

## 41. Dependency Rule

```
LangGraph → AI Tools → NestJS Services → Provider Interfaces → Mock / Keyloop / Future
```

Never `LangGraph → Keyloop API`. Never `LLM → PostgreSQL`.

## 42. First Task Scope

Phase 1 only: monorepo, Next.js, NestJS, worker, shared packages, TS config, lint/format, Docker Compose,
PostgreSQL, Redis, Prisma, initial schema, tenancy, auth, RBAC, mock provider interfaces, seed data, basic
dashboard, unit and integration tests, local dev docs. **Out of scope:** LangGraph agents, RAG, Pinecone, Keyloop, Twilio, voice, autonomous follow-up.

## 43. Implementation Rules

TypeScript. Simple, explicit architecture. Domain logic in NestJS services, AI orchestration in LangGraph, RAG
in the AI/RAG package, integrations behind provider interfaces, Prisma for Postgres, Pinecone for vectors
(no pgvector). No secrets in the frontend. No LLM DB access. Validate all tool and API inputs. Enforce
isolation server-side. Test every important business rule. No invented external contracts, so use mocks until
docs exist. Small functions. No abstraction without a concrete use case. Document architectural decisions
that affect integrations.

## 44. Definition of Done (Phase 1)

`pnpm install` works on a clean checkout. `docker compose up -d` starts Postgres and Redis. `pnpm db:migrate`
and `pnpm db:seed` create the dev DB. `pnpm dev` starts web, API, and worker. A user can sign in → dashboard →
view dealership, vehicles, customers, leads, appointments. Tenant isolation and RBAC are tested. The mock
provider works. The codebase is ready for LangGraph + LangChain + Pinecone.

## 45. Target End State

- "I need a 2026 Rogue under $45k" → Sales Agent → `searchInventory()` → provider → current vehicles → customer.
- "What is your warranty policy?" → retriever → Pinecone → dealership docs → agent → customer.
- "My Sentra is making a grinding noise" → Service Agent → symptoms → tools → availability → booking → advisor when required.
- Future: Agent → typed tool → NestJS service → DealershipProvider → Keyloop. The AI layer stays independent of dealership systems.

## 46. Languages (English / French)

Moncton is in New Brunswick, Canada's only officially bilingual province, so French is a core requirement, not a later add-on.

- **Supported locales:** `en` and `fr-CA`. Each dealership sets `defaultLocale` and `supportedLocales`.
- **Customer-facing AI:** the agent replies in the customer's language. It detects the language on the first
  message, follows the customer if they switch, and stores it on `Conversation.locale` and
  `Customer.preferredLocale`. French replies use natural Canadian French (vocabulary, CAD currency,
  date and number formats), not France French or a word-for-word translation.
- **Guardrails apply in both languages.** Scenario tests (§36) run in English and French.
- **Staff dashboard:** fully translated. Each user picks their language (`User.locale`). Handoff summaries
  (§27) are written in the assigned staff member's language, and the original transcript is kept unchanged.
- **Knowledge/RAG:** documents and chunks carry `language`. Retrieval is cross-lingual (a French question can
  use an English source and vice versa) via a multilingual embedding model. The answer is always in the
  customer's language. EN/FR versions of the same document can be linked as translations. The crawler
  indexes both language versions of the dealership website.
- **Tools and APIs:** results are language-neutral (codes and structured data). The agent or the UI turns
  them into text. API errors return stable codes that the frontend translates.
- **Notifications and follow-up:** sent in `Customer.preferredLocale` from templates in both languages.
  A missing translation blocks the send. Opt-out keywords include `STOP` and `ARRÊT`/`ARRET`.
- **Seed data:** bilingual (a mix of customers who prefer `en` and `fr-CA`, and knowledge documents in both languages).
- **Prompts:** system prompts may be authored in English with an explicit output-language instruction. This
  choice is recorded in an ADR and revisited if French output quality falls short.
