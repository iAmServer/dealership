# Dealership AI

A multi-tenant AI platform for automotive dealerships: sales, service, reception, and follow-up agents,
a staff dashboard, a dealership knowledge base (RAG), and a provider-based CRM/DMS integration layer.
Bilingual: English and Canadian French.

The first target is **Rallye Demo Nissan**, a fictional demo dealership. All seeded data is fictional.

- [Specification](docs/SPEC.md)
- [Staged roadmap](docs/ROADMAP.md): 10 phases split into PR-sized stages, tracked as GitHub issues
- [Architecture](docs/architecture.md) and [architecture decisions](docs/adr/README.md)
- [Phase 1 sign-off](docs/phase-1-sign-off.md)

## Stack

Next.js · NestJS · PostgreSQL + Prisma · Redis + BullMQ · LangGraph · LangChain · OpenAI · Pinecone · pnpm monorepo

## Repository layout

```
apps/
  api/       NestJS REST API              http://localhost:3001
  web/       Next.js staff dashboard      http://localhost:3000  (/en, /fr)
  worker/    Background jobs (BullMQ)
  voice-agent/  LiveKit Agents worker for browser voice calls (Stage 12.2)
packages/
  ai/            RAG: vector store (Pinecone / local), embeddings, ingestion pipeline
  config/        Env validation, locales, CAD/date/phone formatting
  database/      Prisma schema, migrations, generated client and demo seed
  integrations/  DealershipProvider: HubSpot (CRM), Merlin (inventory) and Serti (DMS), plus the mock
  types/         Shared plain TypeScript types
```

## Local development

Requirements: Node.js 22+, pnpm 10 (`corepack enable`), Docker.

```bash
pnpm install
cp .env.example .env
docker compose up -d      # PostgreSQL :5432, Redis :6379
pnpm db:migrate           # apply migrations
pnpm db:seed              # fictional demo data
pnpm knowledge:seed       # index the demo knowledge documents
pnpm dev                  # web, api and worker together
```

**Pinecone (optional locally):** create the index yourself in the Pinecone console with _Custom settings_:
Dense, metric cosine, and dimension **1536** for OpenAI embeddings or **1024** for Pinecone's own
(`EMBEDDINGS_PROVIDER=pinecone`, no OpenAI key needed). Its name goes in
`PINECONE_INDEX`.

Uploaded knowledge files and, without Pinecone keys, local vectors are stored under `FILE_STORAGE_DIR`
(default `.data/files`, git-ignored). The worker crawls dealership websites with headless Chromium:
install it once with `pnpm --filter @dealership/worker exec playwright-core install chromium`.

Then open http://localhost:3000 and sign in with one of the [demo logins](#demo-data). You'll be redirected to `/en` or `/fr` based on your browser language.

To try the customer web chat, open http://localhost:3000/en/chat-demo (or `/fr/chat-demo`). The assistant runs on Groq with the
models set in `.env` (`GROQ_API_KEY`, `AI_MODEL`, `AI_MODEL_MODE`; see `.env.example` and ADR-0010). Without
`GROQ_API_KEY` the assistant replies with a fixed message and hands the conversation to staff.

**Voice calls (optional locally, ADR-0011):** run a LiveKit server (`livekit-server --dev`, or a LiveKit Cloud
project) and set `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` and `VOICE_AGENT_SECRET` in `.env` (see
`.env.example`). `pnpm dev` then also starts the voice agent, which the API dispatches into each call's room.
Without them, the voice agent stays off.

| Command                             | What it does                                                                                                    |
| ----------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `pnpm dev`                          | Builds shared packages, then runs web, API and worker in watch mode                                             |
| `pnpm build`                        | Production build of every package and app                                                                       |
| `pnpm lint`                         | ESLint across the whole repo (single root config)                                                               |
| `pnpm format` / `pnpm format:check` | Prettier                                                                                                        |
| `pnpm typecheck`                    | TypeScript across the whole repo                                                                                |
| `pnpm test`                         | Unit and integration tests. Needs PostgreSQL and Redis running; applies migrations first                        |
| `pnpm test:e2e`                     | Playwright end-to-end tests (English and French). Needs a seeded database; reuses `pnpm dev` servers if running |
| `pnpm db:migrate`                   | Apply migrations; after a schema change, also creates a new migration                                           |
| `pnpm db:seed`                      | Build shared packages, then load fictional demo data. Safe to re-run: it only inserts missing records           |
| `pnpm knowledge:seed`               | Give the demo knowledge documents their content and index them. Safe to re-run                                  |
| `pnpm db:deploy`                    | Apply existing migrations only (CI / production)                                                                |
| `pnpm db:status`                    | Show which migrations the database has applied and which are pending                                            |
| `pnpm db:reset`                     | Drop and recreate the local database                                                                            |
| `pnpm db:studio`                    | Browse the database in Prisma Studio                                                                            |

## Demo data

`pnpm db:seed` loads two **fictional** dealerships. Every name, address, email (`example.com`) and phone
number (`506-555-01xx`) is invented, and both dealerships are flagged `isDemo`. The seed refuses to run
with `NODE_ENV=production`.

| Dealership                   | Vehicles | Customers | Leads | Appointments | Service records | Knowledge docs                        |
| ---------------------------- | -------- | --------- | ----- | ------------ | --------------- | ------------------------------------- |
| Rallye Demo Nissan (Moncton) | 50       | 25        | 20    | 30           | 30              | 10 (EN + FR, not yet indexed)         |
| Riverview Demo Motors        | 5        | 3         | 2     | 2            | 2               | 0 (second tenant for isolation tests) |

About a third of the customers prefer French. Development logins all use the password `DemoPassword!2026`:

| Email                                        | Role                             | Language   |
| -------------------------------------------- | -------------------------------- | ---------- |
| `admin@rallye-demo.example.com`              | Dealership admin                 | en         |
| `sales.manager@rallye-demo.example.com`      | Sales manager                    | fr-CA      |
| `sales@rallye-demo.example.com` / `sales2@…` | Sales agent                      | en / fr-CA |
| `service.manager@rallye-demo.example.com`    | Service manager                  | en         |
| `service@rallye-demo.example.com`            | Service advisor                  | fr-CA      |
| `finance@rallye-demo.example.com`            | Finance                          | en         |
| `admin@riverview-demo.example.com`           | Dealership admin (second tenant) | en         |
| `superadmin@platform.example.com`            | Super admin (all dealerships)    | en         |

## Authentication (API)

| Endpoint             | Purpose                                                                                        |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| `POST /auth/login`   | Email + password. Returns a 15-minute access token and sets an httpOnly `refresh_token` cookie |
| `POST /auth/refresh` | Exchanges the cookie for a new access token and a new cookie (rotation)                        |
| `POST /auth/logout`  | Revokes the refresh token family and clears the cookie                                         |
| `GET /auth/me`       | The signed-in user                                                                             |

Every route requires `Authorization: Bearer <accessToken>` unless marked `@Public()`, and declares the
permissions it needs with `@RequirePermissions(...)` (role → permission map in
`packages/config/src/permissions.ts`). Requests always operate on the caller's own dealership. A super admin
must choose one with the `X-Dealership-Id` header, and that access is audited
([ADR-0003](docs/adr/0003-tenant-context-and-rbac.md)). Reusing an
already-rotated refresh token revokes the whole session family. After 5 failed logins for the same
email and IP within 15 minutes, further attempts get `429` until the window passes. Errors carry a
stable `code` (for example `AUTH_INVALID_CREDENTIALS`) for the frontend to translate.

## Status

Phase 1 (foundation) is complete; see the [sign-off](docs/phase-1-sign-off.md). Next: Phase 2 (mock dealership
domain) and Phase 3 (knowledge/RAG), which can proceed in parallel. See the [roadmap](docs/ROADMAP.md) and the open issues.
