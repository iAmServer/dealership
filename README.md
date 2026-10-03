# Dealership AI

A multi-tenant AI platform for automotive dealerships: sales, service, reception, and follow-up agents,
a staff dashboard, a dealership knowledge base (RAG), and a provider-based CRM/DMS integration layer.
Bilingual: English and Canadian French.

The first target is **Rallye Demo Nissan**, a fictional demo dealership. All seeded data is fictional.

- [Specification](docs/SPEC.md)
- [Staged roadmap](docs/ROADMAP.md): 10 phases split into PR-sized stages, tracked as GitHub issues
- [Architecture decisions](docs/adr/README.md)

## Stack

Next.js · NestJS · PostgreSQL + Prisma · Redis + BullMQ · LangGraph · LangChain · OpenAI · Pinecone · pnpm monorepo

## Repository layout

```
apps/
  api/       NestJS REST API              http://localhost:3001
  web/       Next.js staff dashboard      http://localhost:3000  (/en, /fr)
  worker/    Background jobs (BullMQ)
packages/
  config/    Env validation, locales, CAD/date/phone formatting
  database/  Prisma schema, migrations and generated client
  types/     Shared plain TypeScript types
```

More packages (`integrations`, `ai`) are added by the roadmap stage that first needs them.

## Local development

Requirements: Node.js 22+, pnpm 10 (`corepack enable`), Docker.

```bash
pnpm install
cp .env.example .env
docker compose up -d      # PostgreSQL :5432, Redis :6379
pnpm db:migrate           # apply migrations
pnpm db:seed              # fictional demo data
pnpm dev                  # web, api and worker together
```

Then open http://localhost:3000. You'll be redirected to `/en` or `/fr` based on your browser language.

| Command                             | What it does                                                             |
| ----------------------------------- | ------------------------------------------------------------------------ |
| `pnpm dev`                          | Builds shared packages, then runs web, API and worker in watch mode      |
| `pnpm build`                        | Production build of every package and app                                |
| `pnpm lint`                         | ESLint across the whole repo (single root config)                        |
| `pnpm format` / `pnpm format:check` | Prettier                                                                 |
| `pnpm typecheck`                    | TypeScript across the whole repo                                         |
| `pnpm test`                         | Unit and integration tests (the worker's Redis test needs Redis running) |

`pnpm db:migrate` and `pnpm db:seed` arrive in Stages 1.2 and 1.3.

## Status

Phase 1 in progress. See the [roadmap](docs/ROADMAP.md) and the open issues.
