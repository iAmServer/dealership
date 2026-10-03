# Phase 1 sign-off

Checked against SPEC §44 on **2026-10-03**, on a fresh clone of `main` at `0b1e793` with a new, empty
PostgreSQL database.

| SPEC §44 requirement                                                           | Result          | Evidence                                                                                                                                                                                                                                     |
| ------------------------------------------------------------------------------ | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm install` works on a clean checkout                                       | ✅              | `pnpm install --frozen-lockfile` in about 4 s. Found and fixed in this stage: the Prisma client was not generated on install, so `pnpm db:seed` failed on a fresh clone. `packages/database` now runs `prisma generate` on `postinstall`.    |
| `docker compose up -d` starts PostgreSQL and Redis                             | ⚠️ Not run here | The verification sandbox has no Docker daemon. The same versions (PostgreSQL 16, Redis 7) ran locally instead, and CI uses the same images as service containers. Run `docker compose up -d` once on a developer machine to close this item. |
| `pnpm db:migrate` and `pnpm db:seed` create the development database           | ✅              | All 3 migrations applied to an empty database. The seed created Rallye Demo Nissan (50 vehicles, 25 customers, 20 leads, 30 appointments, 30 service records, 10 knowledge documents) and Riverview Demo Motors.                             |
| `pnpm dev` starts Next.js, NestJS and the worker                               | ✅              | `[api] listening on :3001`, `[worker] connected to Redis`, Next ready on :3000. `/health` returned `{"status":"ok","database":"ok"}`.                                                                                                        |
| Sign in → dashboard → dealership → vehicles → customers → leads → appointments | ✅              | Playwright: 7 of 7 passed on the fresh clone, including the full journey in English and in French.                                                                                                                                           |
| Tenant isolation is tested                                                     | ✅              | DB foreign-key tests, provider isolation tests, API isolation tests (lists, details, header spoofing, SUPER_ADMIN), read-API 404 tests.                                                                                                      |
| RBAC is tested                                                                 | ✅              | Permission-map unit tests, a role × endpoint integration matrix, a test that every route declares its access, a finance-user e2e test.                                                                                                       |
| Mock dealership provider is functional                                         | ✅              | 17 tests: search, lookups, service history, slots, booking with capacity, leads, isolation.                                                                                                                                                  |
| Ready for LangGraph + LangChain + Pinecone                                     | ✅              | Domain types are serializable for graph state; providers are tenant-bound; ADR-0002 and ADR-0003 define how tools receive tenant context.                                                                                                    |

Also on the fresh clone: `pnpm lint`, `pnpm typecheck`, `pnpm test` (99 tests) and `pnpm build` all passed.

## Known gaps carried forward

- **GitHub Actions has never run.** Every run fails at startup with an account-level error (see PR #33). All
  merges so far were verified locally, as above. Check the repository's Actions settings and the account's
  Actions billing.
- The login limiter is in memory (per API instance). It moves to Redis before running more than one API instance.
- Appointment opening hours and capacity are constants in the mock provider until Stage 2.3.
- `pnpm db:reset` wasn't run by the agent: Prisma refuses `migrate reset` from an AI agent without explicit user consent.
