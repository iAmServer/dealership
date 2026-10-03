# ADR-0001: PostgreSQL as system of record, with tenant integrity in the schema

- Status: Accepted
- Stage: 1.2

## Context

SPEC §5 and §29 make PostgreSQL the authoritative store and require dealership isolation to be enforced
server-side. Pinecone holds vectors only (no pgvector). Isolation checks in services can be forgotten in a
single query. A mistake there can link records across dealerships, for example a lead in dealership A
pointing at a customer in dealership B.

## Decision

1. **Prisma 7 + PostgreSQL** in `packages/database`. The client is generated at build time and talks to Postgres
   through the `@prisma/adapter-pg` driver adapter. The connection URL is configured in `prisma.config.ts`.
2. Every dealership-owned table has a `dealershipId` column. It is nullable only on `User` (SUPER_ADMIN) and
   `AuditLog` (platform-level events). A test checks this against the live schema.
3. Every dealership-owned model that other models reference declares `@@unique([dealershipId, id])`.
   Relations between dealership-owned models use **composite foreign keys** `(dealershipId, parentId)`.
   PostgreSQL therefore rejects a row whose parent belongs to another dealership, whatever the service code does.
4. Inventory (`Vehicle`) and customer-owned vehicles (`CustomerVehicle`) are separate tables, so a customer's
   car can never show up in inventory search. Service history (`ServiceRecord`) references `CustomerVehicle`.
5. Locale columns (`en` / `fr-CA`) are strings validated by the application. Prisma enum values cannot contain `-`.
6. Records that may come from an external DMS/CRM carry `source` / `dataSource` (`MOCK` | `KEYLOOP`) and
   `externalId`. The Keyloop mapping (Phase 10) can then upsert without schema changes.

## Consequences

- Composite foreign keys use `ON DELETE RESTRICT` (or `CASCADE` for owned children such as messages and
  chunks). `SET NULL` would also null `dealershipId`, which is not allowed.
- Creating related records uses scalar ids (`customerId`, `dealershipId`) rather than nested `connect`.
- Service-layer filtering by `dealershipId` is still required for every read (Stage 1.5). The schema
  constraint is a second layer, not a replacement.
