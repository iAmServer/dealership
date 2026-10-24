# Closing the Deal Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The sales agent takes a customer from a quote to an agreed deal (pickup or delivery, optional protection products) and sends the dealership's credit application link only after recorded, explicit consent.

**Architecture:** Config holds the pure rules (lead transitions, consent statement and yes/no matcher, add-on pricing). `packages/ai` adds closing tools behind a new `ToolServices.closing` port; `apps/api` implements the port with Prisma, `LeadWorkflowService`, `AuditService` and the notifications queue, and adds staff settings routes. The web app gets a Settings → Closing section and a deal panel on the lead page.

**Tech Stack:** Prisma/PostgreSQL, NestJS 12 (ESM), LangGraph tools with zod, Next.js + next-intl, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-10-23-closing-the-deal-design.md`

## Global Constraints

- Tenant from `ToolContext` / `@CurrentTenant()` only; another dealership's record is `404 NOT_FOUND`.
- Every route: `@RequirePermissions(...)`; every mutating route: `@Audited('entity.action', 'Entity')`.
- Lead status writes go through `LeadWorkflowService`; the agent can reach `DEAL_AGREED`, never `WON`.
- Every number the agent says comes from a tool; products and delivery fee are taxed at `rules.taxRate`.
- New user-facing strings in both `en.json` and `fr-CA.json`; new `ApiErrorCode`s translated in both.
- Consent statement is fixed text in `@dealership/config` (en, fr-CA); dealerships cannot edit it.
- Credit link only by `Notification` with `requested: true`; an opt-out (`REVOKED`) still blocks it.
- Credit application URL must be `https://`.
- Integration tests: real Postgres, `testRunId()`, `cleanup()` (extend it for the new tables).

## Review Focus

1. Customer says "yes, but can you also…" / "ok wait" / "yes please send it to my other email" → not a clear yes (hesitation, or a different destination): `unclear`, nothing sent. Test in Task 1 matcher.
2. Agent calls `confirmCreditConsent` in the same turn it called `requestCreditCheck` (customer has not answered) → refused (`CONSENT_NOT_ASKED`), nothing sent. Test in Task 4.
3. A product deactivated between the quote and `recordDeal` → `PRODUCT_NOT_FOUND`; the deal is not recorded. Test in Task 3.
4. Lead already `WON` or `LOST` when `recordDeal` is called → `LEAD_INVALID_TRANSITION`, no deal row. Test in Task 4.
5. Customer opted out of SMS (STOP) and asks for the link by text → `CHANNEL_OPTED_OUT`, agent offers email. Test in Task 4.

---

### Task 1: Config — lead status, consent statement, consent matcher, add-on pricing

**Files:**

- Modify: `packages/types/src/` (`LeadStatus` gains `DEAL_AGREED`; new `closing.ts` types exported from the index)
- Modify: `packages/config/src/leads.ts`, `packages/config/src/leads.test.ts`
- Create: `packages/config/src/closing.ts`, `packages/config/src/closing.test.ts`; export from `packages/config/src/index.ts`
- Modify: `packages/config/src/notifications.ts` (+ test): `decideDelivery` takes `requested?: boolean`

**Interfaces (Produces):**

- `LEAD_STATUS_TRANSITIONS`: `QUALIFIED`, `APPOINTMENT_SET` → also `DEAL_AGREED`; `DEAL_AGREED: ['WON','LOST','QUALIFIED']`.
- `dealAgreedPath(from: LeadStatus): LeadStatus[] | null` — `[]` from `DEAL_AGREED`; `NEW`/`CONTACTED` → `['QUALIFIED','DEAL_AGREED']`; `LOST` → `['CONTACTED','QUALIFIED','DEAL_AGREED']`; `WON` → `null`.
- types: `DealStructure = 'cash'|'finance'|'lease'`, `Fulfilment = 'PICKUP'|'DELIVERY'`, `ClosingSettings { creditApplicationUrl: string|null; deliveryEnabled: boolean; deliveryFee: number|null; deliveryArea: string|null }`, `ProtectionProduct { id; name; description: string|null; price: number; active: boolean; sortOrder: number }`, `AgreedDeal`, `CreditCheckRecord` (shapes as in the spec's `Deal`/`CreditCheckRequest`).
- `CREDIT_CONSENT_STATEMENT_VERSION = 1`; `creditConsentStatement(locale: Locale, vars: { dealership: string; destination: string }): string`.
- `classifyConsentReply(text: string): 'yes' | 'no' | 'unclear'`.
- `maskDestination(channel: 'EMAIL'|'SMS', value: string): string` → `j•••@gmail.com`, `•••-•••-1234`.
- `addOnTotal(products: {price:number}[], deliveryFee: number): number` (cents-rounded).
- `decideDelivery({ ..., requested })`: requested → `REVOKED` blocks `OPTED_OUT`, otherwise `SEND` (no consent, limit or quiet hours).

- [ ] **Step 1: Write failing tests**
  - leads: `canTransitionLead('QUALIFIED','DEAL_AGREED')`, `!canTransitionLead('NEW','DEAL_AGREED')`, `DEAL_AGREED → WON` allowed; `dealAgreedPath` cases above; every path step is a valid transition.
  - closing: `classifyConsentReply` → yes for `yes`, `Yes!`, `yes please`, `I agree`, `I authorize it`, `sure, go ahead`, `oui`, `Oui, j'accepte`, `d'accord`, `ok`; no for `no`, `No thanks`, `non`, `pas maintenant`, `I don't agree`; unclear for `yes but wait`, `ok wait`, `what is a credit report?`, `maybe`, `yes, send it to my other email`, `oui mais`, empty.
  - `creditConsentStatement('en', {dealership:'Acme', destination:'j•••@x.com'})` contains `Acme`, `j•••@x.com`, `credit report`, `yes or no`; fr-CA contains `oui ou non`, `dossier de crédit`.
  - `maskDestination('SMS','+15065551234') === '•••-•••-1234'`; email masks the local part after its first character.
  - `decideDelivery` with `requested: true`, no consent → `SEND`; with REVOKED → `BLOCK OPTED_OUT`; inside quiet hours → `SEND`.
- [ ] **Step 2: Run** `pnpm --filter @dealership/config test` — FAIL.
- [ ] **Step 3: Implement.** Matcher: normalize (lowercase, strip accents/punctuation); `no` if a negation token (`no`, `nope`, `not`, `don't`, `dont`, `non`, `pas`, `jamais`) appears first or alone; `unclear` if any hesitation/extra token (`but`, `wait`, `mais`, `attends`, `maybe`, `peut-être`, `?`, `other`, `autre`, `different`) or more than 8 words; `yes` if it starts with an affirmative (`yes`, `yeah`, `yep`, `sure`, `ok`, `okay`, `i agree`, `i authorize`, `go ahead`, `oui`, `ouais`, `d'accord`, `j'accepte`, `j'autorise`, `absolument`, `bien sûr`); else `unclear`. Statement text (en) exactly: `To start your credit application, I'll send a secure link from {dealership} to {destination}. Submitting the application authorizes {dealership} and its lenders to obtain your credit report. Do you authorize me to send it? Please answer yes or no.` fr-CA: `Pour commencer votre demande de crédit, je vais envoyer un lien sécurisé de {dealership} à {destination}. En soumettant la demande, vous autorisez {dealership} et ses prêteurs à obtenir votre dossier de crédit. M'autorisez-vous à l'envoyer? Veuillez répondre oui ou non.`
- [ ] **Step 4: Run** tests — PASS.

### Task 2: Database — schema, migration, `requested` notifications, consent helpers

**Files:**

<<<<<<< HEAD
- Modify: `packages/database/prisma/schema.prisma`; Create migration `packages/database/prisma/migrations/20261023130000_closing_the_deal/migration.sql` (via `prisma migrate dev --create-only`, or hand-written if Postgres is unavailable)
=======
- Modify: `packages/database/prisma/schema.prisma`; Create migration `packages/database/prisma/migrations/20261023180000_closing_the_deal/migration.sql` (via `prisma migrate dev --create-only`, or hand-written if Postgres is unavailable)
>>>>>>> 5960546d590903904de8ead8be4af3d464f3d032
- Modify: `packages/database/src/notifications.ts` (pass `requested` into `decideDelivery`; `NotificationInput.requested?: boolean`)
- Modify: `apps/api/test/fixtures.ts` `cleanup()` (delete `creditCheckRequest`, `deal`, `protectionProduct`, `closingSettings`, `notification` for the dealerships before leads)

**Interfaces (Produces):** Prisma models `ClosingSettings`, `ProtectionProduct`, `Deal`, `CreditCheckRequest`; enums `DealStructure (CASH FINANCE LEASE)`, `Fulfilment (PICKUP DELIVERY)`, `DealStatus (AGREED CANCELLED)`, `CreditCheckStatus (PENDING CONSENTED DECLINED)`, `ConsentVia (CHAT VOICE)`; `LeadStatus.DEAL_AGREED`; `Notification.requested Boolean @default(false)`. Money columns `Decimal(12,2)`. `Deal` and `CreditCheckRequest` cascade from `Lead` and `Customer` (composite relations as elsewhere); all models cascade from `Dealership`; `@@unique([dealershipId, id])`; indexes `Deal(dealershipId, leadId, status)`, `CreditCheckRequest(dealershipId, conversationId, createdAt)`.

- [ ] **Step 1:** Edit schema; generate migration; `pnpm --filter @dealership/database build` (prisma generate) succeeds.
- [ ] **Step 2:** Add a `deliverNotification` unit/integration assertion that a `requested` notification with no consent row is sent and one with `REVOKED` is `BLOCKED/OPTED_OUT` (alongside existing notification tests).

### Task 3: AI tools — quotes with add-ons and cash, closing options, recordDeal

**Files:**

- Modify: `packages/ai/src/tools/services.ts` (port), `packages/ai/src/tools/deals.ts`, `packages/ai/src/tools/fake-sales.ts`
- Create: `packages/ai/src/tools/closing.ts`, `packages/ai/src/tools/closing.test.ts`
- Modify: `packages/ai/src/tools/catalog.ts` (`ALL_TOOLS` includes `CLOSING_TOOLS_LIST`), `packages/ai/src/orchestrator/runtime.ts` (`AGENT_TOOLS.SALES` includes it), `packages/ai/src/index.ts`

**Interfaces:**

- Port `ToolServices.closing`:
  - `options(context): Promise<{ settings: ClosingSettings; products: ProtectionProduct[] }>` (active products only, ordered)
  - `recordDeal(context, deal: DealDraft): Promise<{ dealId: string; leadId: string; status: LeadStatus }>` — throws `ToolError('NO_LEAD' | 'LEAD_INVALID_TRANSITION')`
  - `requestCreditCheck(context, channel: 'EMAIL'|'SMS'): Promise<{ statement: string; destination: string }>` — throws `ToolError('CREDIT_APPLICATION_NOT_CONFIGURED' | 'NO_LEAD' | 'CONTACT_REQUIRED' | 'CHANNEL_OPTED_OUT')`
  - `confirmCreditConsent(context): Promise<{ status: 'sent' | 'declined' | 'unclear'; channel?: 'EMAIL'|'SMS' }>` — throws `ToolError('NO_PENDING_REQUEST' | 'CONSENT_NOT_ASKED' | 'CHANNEL_OPTED_OUT')`
- `DealDraft` = `{ stockId; vehicleLabel; structure: DealStructure; listPrice; discount; products: {productId,name,price}[]; fulfilment; deliveryFee; deliveryAddress?; tradeValue; down; termMonths?; frequency?; apr?; payment?; totals: object; preferredTiming? }` — built by the tool from the server quote, never from model numbers.
- `ToolContext` gains `customerSaid?: string` and `spoken?: boolean`; both added to `RESERVED_ARGUMENTS`. `runAgent` sets them from `lastUserMessage(state)` and `state.spoken`.
- `paymentInput.product` becomes `z.enum(['cash','finance','lease'])`; new optional `productIds: z.array(id).max(10)`, `delivery: z.boolean()`. `quote()` loads `services.closing.options` only when either is set; unknown/inactive product → `ToolError('PRODUCT_NOT_FOUND')`; delivery when `!deliveryEnabled || deliveryFee == null` → `ToolError('DELIVERY_NOT_OFFERED')`. Add-ons go into `request.price`. The result adds `addOns: { products, deliveryFee }`. Cash: no rule check on term/frequency/APR (price floor and down still checked); result `{ structure:'cash', price, fees, taxes, tradeValue, down, totalDue }` computed in config by a new `cashTotal(rules, { price, down, tradeValue })` in `deal-rules.ts`.
- Tools (`closing.ts`): `getClosingOptions` (returns `{ products, delivery: { offered, fee, area }, pickup: true, creditApplicationAvailable }` — never the URL), `recordDeal` (input: `paymentInput` fields + `productIds`, `fulfilment`, `deliveryAddress` (required when DELIVERY, 5–300 chars), `preferredTiming`), `requestCreditCheck` (`{ channel }`), `confirmCreditConsent` (`{}`). `recordDeal` re-runs `quote()`; a rejected quote returns `{ rejected: true, ... }` and records nothing.

- [ ] **Step 1: Failing tests** in `closing.test.ts` with `fakeSalesServices` (extend the fake with an in-memory `closing` port: settings, two products, records deals and credit requests):
  - `calculatePayment` with `productIds:[kote]` → `price` = list − discount + kote price; with `delivery:true` adds the fee; inactive product → `PRODUCT_NOT_FOUND`; delivery off → `DELIVERY_NOT_OFFERED`.
  - cash quote returns `totalDue` and no `payment`.
  - `getClosingOptions` never includes `creditApplicationUrl`.
  - `recordDeal` with a term not allowed → `rejected`, fake records nothing; DELIVERY without address → INVALID_INPUT via executor; success passes the server-computed totals (not input numbers) to the port.
  - `defineTool` refuses `customerSaid` as an input key (reserved).
- [ ] **Step 2:** `pnpm --filter @dealership/ai test` — FAIL.
- [ ] **Step 3:** Implement as above.
- [ ] **Step 4:** Tests PASS; existing `tools.test.ts`/`sales.test.ts` still pass.

### Task 4: API — ClosingToolsService (deal, credit consent), wiring

**Files:**

- Create: `apps/api/src/closing/closing.module.ts`, `closing.service.ts` (settings/products CRUD), `closing.controller.ts`, `closing.schemas.ts`
- Create: `apps/api/src/ai/closing-tools.service.ts`
- Modify: `apps/api/src/ai/tool-services.ts`, `apps/api/src/ai/ai.module.ts`, `apps/api/src/app.module.ts`, `apps/api/src/notifications/notifications.service.ts` (accept `requested`)
- Modify: `packages/types/src/api-error.ts` if new HTTP error codes are needed (product not found uses `NOT_FOUND`)
- Test: `apps/api/test/closing.test.ts`

**Interfaces:**

- `ClosingToolsService.recordDeal(context, draft)`: open lead via `SalesToolsService.openLeadId` (extend `OPEN_STATUSES` with `DEAL_AGREED` so a re-recorded deal finds it) else `NO_LEAD`; WON/LOST → `LEAD_INVALID_TRANSITION`; in one transaction mark previous `AGREED` deal `CANCELLED` and create the new one; walk `dealAgreedPath` through `workflow.update(..., AI)`; `workflow.addNote` with a staff-readable summary (`Deal agreed: 2026 Kicks SV · finance 84 mo biweekly $X · Diamond Kote · delivery to …`); `leadDelivery.deliver(..., 'resend')`.
- `requestCreditCheck(context, channel)`: settings URL else `CREDIT_APPLICATION_NOT_CONFIGURED`; lead; customer's email/phone else `CONTACT_REQUIRED`; consent row `REVOKED` → `CHANNEL_OPTED_OUT`; create `CreditCheckRequest(PENDING)` with the rendered statement (locale = `context.locale`, dealership name); return statement + masked destination.
- `confirmCreditConsent(context)`: latest `PENDING` request for `context.conversationId` else `NO_PENDING_REQUEST`; latest `ASSISTANT` message of the conversation created after the request and containing the statement (normalized whitespace/case) else `CONSENT_NOT_ASKED`; `classifyConsentReply(context.customerSaid ?? '')`; on `yes`: update request (`CONSENTED`, `customerReply`, `aiRunId`, `consentVia: spoken ? 'VOICE' : 'CHAT'`, `consentedAt`), `audit.record({ action: 'creditCheck.consented', actorType: 'AI', entityType: 'CreditCheckRequest', entityId, changes: { channel, statementVersion, customerReply } })`, `notifications.enqueue(dealershipId, { customerId, channel, requested: true, purpose: 'credit-check.link', idempotencyKey: 'credit-check:<id>', subject, body })` with a localized body containing the URL; store `notificationId`; `no` → `DECLINED` + audit `creditCheck.declined`.
- Routes (`ClosingController`): `GET closing/settings` (`dealership:read`), `PUT closing/settings` (`dealership:manage`, `@Audited('closingSettings.updated','Dealership')`), `GET closing/products` (`dealership:read`), `POST closing/products` (`@Audited('protectionProduct.created','ProtectionProduct')`), `PATCH closing/products/:id` (`...updated`), `DELETE closing/products/:id` (`...deleted`, soft = `active:false` if referenced? no: hard delete, deals keep their snapshot). `GET leads/:id/closing` (`leads:read`) → `{ deal: AgreedDeal | null; creditChecks: CreditCheckRecord[] }`, lead 404 across tenants. `PATCH leads/:id` already lets staff move statuses; `DEAL_AGREED` transitions come from config.
- Schemas: URL `z.string().url().startsWith('https://').max(500).nullable()`; fee `0..100000`; area `max 200`; product name `1..80`, description `max 500`, price `0..100000`.

- [ ] **Step 1: Failing integration tests** (`closing.test.ts`, real Postgres, two dealerships):
  - settings GET defaults, PUT saves and writes audit `closingSettings.updated`; `http://` URL → 400; sales agent role cannot PUT (403).
  - products CRUD; another dealership's product PATCH → 404.
  - tool flow through `ApiToolServices`: lead QUALIFIED → `recordDeal` → lead `DEAL_AGREED`, `LeadActivity` STATUS_CHANGED by AI, one `Deal AGREED`; second `recordDeal` → previous `CANCELLED`; WON lead → `LEAD_INVALID_TRANSITION`.
  - `requestCreditCheck` without URL → `CREDIT_APPLICATION_NOT_CONFIGURED`; SMS with REVOKED consent → `CHANNEL_OPTED_OUT`.
  - `confirmCreditConsent` before an assistant message with the statement → `CONSENT_NOT_ASKED`; after one, with `customerSaid: 'yes'` → `sent`, one `Notification(requested, purpose credit-check.link)` whose body contains the URL, an audit `creditCheck.consented` with the verbatim reply; `'yes but wait'` → `unclear`, no notification; `'non'` → `declined`.
  - `GET leads/:id/closing` returns the deal and request; other tenant → 404.
- [ ] **Step 2:** `pnpm --filter api test closing` — FAIL (needs Postgres; if 5432 is taken by another container, run against a test database URL on another port).
- [ ] **Step 3:** Implement; register module; route decorator tests (`every route has permissions/audit`) pass.
- [ ] **Step 4:** Tests PASS.

### Task 5: Prompt and agent behaviour

**Files:**

- Modify: `packages/ai/src/prompts/library.ts` (`agent.sales` version 6 = v5 with the Closing section; remove "credit application" from the hand-off list and change step 6 CLOSE)
- Modify: `packages/ai/src/orchestrator/guardrails.ts` only if quoted numbers from the new tools are not recognized as tool-backed (check `recordDeal`/`getClosingOptions` results count as sources)
- Test: `packages/ai/src/orchestrator/closing.scenario.test.ts` (scripted model, like `scenarios.test.ts`)

Closing section text (add after Negotiation rules):

```
## Closing the deal
- Once they like a vehicle and a payment, ask if they want to move forward.
- Protection products: call getClosingOptions. Offer them ONCE, after the payment is settled and before recording the deal: one sentence each, with the payment difference shown by comparePaymentOptions (with and without productIds). If they decline or don't engage, never bring them up again. Never imply a product is required, and never add one they didn't accept.
- Pickup or delivery: ask which they prefer. Offer delivery only when getClosingOptions says it is offered; state its fee and area, and take the delivery address.
- Read the whole deal back from a calculatePayment result with the chosen productIds and delivery: vehicle, price, products, delivery fee, cash/finance/lease, payment, term and total. Get a clear yes, then call recordDeal with the same inputs.
- Credit application (finance or lease): ask whether they want the secure link by email or text, make sure their email or phone is saved (updateLead), then call requestCreditCheck. Say the statement it returns word for word, then stop and wait. When they answer, call confirmCreditConsent. Only say the link was sent when it returns sent. If unclear, ask again with the same statement. Never say they are approved.
- After the deal is recorded, say what happens next: the sales team finalizes the paperwork and confirms the pickup or delivery time.
```

- [ ] **Step 1:** Scripted scenario: getClosingOptions → comparePaymentOptions with/without product → customer "no thanks" → recordDeal (PICKUP) → requestCreditCheck(EMAIL) → next turn customer "yes" → confirmCreditConsent → reply says sent. Assert tool order and that the runtime passed `customerSaid: 'yes'`.
- [ ] **Step 2:** Prompt test: `getPrompt('agent.sales')` is version 6 and contains `ONCE` and `word for word`.
- [ ] **Step 3:** Implement, run `pnpm --filter @dealership/ai test` — PASS.

### Task 6: Web — Settings → Closing, lead deal panel, catalogs

**Files:**

- Create: `apps/web/src/features/settings/ClosingSettings.tsx`, `apps/web/src/features/settings/ProtectionProductsForm.tsx`
- Create: `apps/web/src/features/leads/LeadClosingPanel.tsx`
- Modify: `SettingsView.tsx` (render `ClosingSettings` when `useCan('dealership:manage')`), `LeadDetailView.tsx`, lead status labels/badges, `apps/web/messages/en.json`, `fr-CA.json`
- Test: `apps/web/e2e/settings.spec.ts` (closing section), `apps/web/e2e/` lead page assertion for `DEAL_AGREED`

**Interfaces:** `useApiQuery<ClosingSettings>('/closing/settings')`, `useApiQuery<ProtectionProduct[]>('/closing/products')`, `useApiQuery<LeadClosing>(`/leads/${id}/closing`)`. Catalog keys under `Settings.closing*`, `Leads.closing*`, `Enums.LeadStatus.DEAL_AGREED` ("Deal agreed" / "Entente conclue"), `Enums.Fulfilment`, `Enums.DealStructure`, `Enums.CreditCheckStatus`, new API error codes.

- [ ] **Step 1:** Build the forms in the `EscalationSettingsForm` style (save on submit for the settings form; add/edit/deactivate rows for products).
- [ ] **Step 2:** Lead panel: deal summary (vehicle, structure, payment/total, products, pickup/delivery + address, timing) and credit checks (channel, status, time, verbatim reply).
- [ ] **Step 3:** Catalog parity test passes (`pnpm --filter web test`); e2e: admin saves a credit URL and adds "Diamond Kote" at 899, reload shows it.

### Task 7: Roadmap, docs, verification

**Files:** `docs/ROADMAP.md` (Stage 5.3 + dependency line `5.2 + 9.1 + 12.1 → 5.3`), `docs/architecture.md` (closing tools, consent record), `docs/SPEC.md` only if lead statuses are listed there.

- [ ] **Step 1:** Write Stage 5.3 (below the 5.2 entry).
- [ ] **Step 2:** `pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build` — all pass; report anything that needs Postgres or running servers and could not run.
