# ADR-0003: Tenant context and role-based access

- Status: Accepted
- Stage: 1.5

## Context

SPEC §5 requires dealership isolation enforced by NestJS, never by the frontend, and SPEC §6 requires
server-side permissions. SPEC §41 adds that the LLM must never supply a dealership ID. SUPER_ADMIN must
be able to support any dealership without that ability leaking into normal requests.

## Decision

1. **Tenant comes from the principal.** `TenantGuard` sets `request.tenant` from the verified access token's
   `dealershipId`. Request bodies, query strings, route params and headers are ignored for dealership users.
2. **SUPER_ADMIN must choose a dealership explicitly** with the `X-Dealership-Id` header. Without it,
   tenant-scoped routes return `400 TENANT_REQUIRED`, so there is no implicit "all dealerships" mode. Every
   such access writes a `tenant.super_admin_access` audit event. Platform-wide endpoints, when they exist,
   will be separate routes with their own permission.
3. **Services take `dealershipId` first** and always filter on it (`findFirst({ where: { id, dealershipId } })`).
   Another dealership's record returns `404 NOT_FOUND`, not `403`, so callers can't learn that it exists.
4. **Permissions, not roles, guard routes.** `ROLE_PERMISSIONS` in `@dealership/config` maps each role to
   permissions (SPEC §6). Routes use `@RequirePermissions(...)`, `@AuthenticatedOnly()` or `@Public()`.
   A test fails if any route declares none of these. The web app reads the same map only to hide controls.
5. **Global guard order** (registered in `AppModule`): `JwtAuthGuard` → `PermissionsGuard` → `TenantGuard`.
   Denials are audited as `permission.denied`.
6. **AI tools** (Phase 4) will receive the tenant from the conversation session through the same
   `TenantContext` shape. Tool schemas never include `dealershipId`.

## Consequences

- The database's composite foreign keys (ADR-0001) are a second layer under these checks.
- The permission map lives in `@dealership/config` rather than `@dealership/types`, because it is runtime data
  and `@dealership/types` holds types only.
