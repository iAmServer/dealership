# ADR-0002: Dealership providers are bound to one dealership

- Status: Accepted
- Stage: 1.6

## Context

SPEC §9 defines `DealershipProvider` with methods that take no dealership ID, such as `getVehicle(vehicleId)`.
The application must stay independent of Keyloop (SPEC §10, §41), and a tool or service must never be able
to read another dealership's data through a provider.

## Decision

1. A provider instance is created **for one dealership** and exposes it as `readonly dealershipId`. Every
   query it runs is filtered by that ID. The SPEC §9 method signatures stay as written.
2. `DealershipProviderFactory.forDealership(dealershipId)` in the API picks the implementation from
   `Dealership.provider` (`MOCK` | `KEYLOOP`). Callers pass the tenant's ID from `TenantContext`
   (ADR-0003) and never learn which implementation they received.
3. A dealership set to `KEYLOOP` while `KEYLOOP_ENABLED=false` gets an `UNAVAILABLE` error. It
   **never falls back to mock data**: serving demo inventory to a real dealership's customers would break
   guardrails 1, 2 and 5 (SPEC §28).
4. `MockDealershipProvider` reads and writes the local PostgreSQL tables. Its opening hours and capacity are
   constants until Stage 2.3 adds per-dealership scheduling.
5. `KeyloopDealershipProvider`, `KeyloopClient` and the mapper exist only as seams. Every method throws
   `NOT_IMPLEMENTED`, and no Keyloop endpoint, payload or authentication scheme is modelled until approved
   documentation exists (Phase 10).
6. Provider errors use `DealershipProviderError` with codes `NOT_FOUND`, `CONFLICT`, `INVALID_REQUEST`,
   `UNAVAILABLE` and `NOT_IMPLEMENTED`. References to another dealership's records surface as `NOT_FOUND`.
7. Domain types (`Vehicle`, `Customer`, `Lead`, `Appointment`, `ServiceRecord`) live in `@dealership/types`.
   They use ISO strings for dates and omit absent values, so they can go over the API and into AI graph
   state (SPEC §12) unchanged.

## Consequences

- AI tools (Phase 4) get a provider from the factory with the conversation's tenant. They can't name a dealership.
- `getAppointments` returns **open slots**, as SPEC §9 implies (`AppointmentSlot[]`). Listing existing
  bookings is a separate service method in Stage 2.3.
