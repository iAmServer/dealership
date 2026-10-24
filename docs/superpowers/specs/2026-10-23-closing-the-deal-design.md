# Closing the deal: credit link, pickup or delivery, protection products

Stage 5.3 of the sales agent. Design agreed 2026-10-23.

## Why

The sales agent can already find a vehicle, quote payments within the dealership's deal rules, estimate a
trade and apply a discount. It stops there: a customer who is ready to buy is handed to staff with a note.
The point of the agent is to close: take the customer from a quote to an agreed deal, start their credit
application, settle how they get the car (pickup or delivery for a fee), and offer the dealership's
protection products (e.g. Diamond Kote paint protection, Sound Shield) the way a good salesperson would,
without being pushy.

## Goals

1. The agent takes a customer from a quote to an **agreed deal**: vehicle, price (with any approved
   discount), cash / finance / lease structure, trade, protection products, pickup or delivery. Every number
   comes from the server; the deal is recorded and the lead moves to a new `DEAL_AGREED` status.
2. The agent sends the dealership's **credit application link** by email or SMS, only after the customer
   explicitly authorizes it in the conversation, by text or voice. The consent is recorded word for word and
   audited, and the server checks it before anything is sent.
3. **Pickup or delivery**: the customer picks the car up at the dealership, or the dealership delivers it
   for a configured fee, as part of the deal.
4. **Protection products**: the dealership configures a list of products with prices; the agent offers
   them once, at the right moment, with their effect on the payment.
5. Staff configure all of this on a new **Settings → Closing** section, in English and French.

## Non-goals

- Document e-signing (DocuSign or similar). Out of scope for now.
- A credit bureau or lender integration. The link is the dealership's own credit application URL.
- Scheduling the pickup or delivery appointment. Paperwork and credit come first; staff schedule it.
  The agent records the customer's preferred timing as a note.
- Marking a lead `WON`. That stays a staff decision after paperwork and payment.
- Geocoding or distance checks for delivery.

## Anti-goals (a failure even if it works)

- The agent sends the credit link, or says it did, without a recorded, explicit yes.
- The agent invents a price, fee, product price, payment or tax, or quotes a product the dealership does not
  sell.
- The agent pushes products: raises them again after a no, implies they are required, or bundles them into a
  quote the customer did not ask for.
- The agent tells the customer they are approved, or that the deal is final before staff complete it.
- Anything here lets the model supply a `dealershipId`, customer or lead id (SPEC §5).

## Decisions (made with the user)

| Question                                 | Decision                                                                                                                                                                                                                                                                                         |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Where the credit link points             | A **dealership-configured URL** (its own credit application, e.g. a Dealertrack, RouteOne or 700Credit form). No provider integration.                                                                                                                                                           |
| How products and delivery are configured | A **Settings page**: products (name, description, price, active, order), delivery offered on/off, delivery fee, delivery area description. Stored per dealership.                                                                                                                                |
| What "closed" means                      | A new lead status **`DEAL_AGREED`**: the agent records the deal and moves the lead there. Staff move it to `WON` (or back) after paperwork.                                                                                                                                                      |
| How credit consent is captured           | **Explicit yes to a fixed statement**: the agent says a fixed bilingual consent statement; only a clear yes in the customer's next message counts; the statement, the customer's exact words, channel, time and conversation are stored and audited; the server checks all of it before sending. |

## Design

### Data (Prisma, one migration)

- `LeadStatus` gains `DEAL_AGREED`.
- `ClosingSettings` (one row per dealership, absent = defaults): `creditApplicationUrl String?`,
  `deliveryEnabled Boolean @default(false)`, `deliveryFee Decimal?`, `deliveryArea String?` (free text shown to
  the customer, e.g. "Within 100 km of Halifax"), `updatedById`, `updatedAt`.
- `ProtectionProduct`: `dealershipId`, `id`, `name`, `description`, `price Decimal`, `active Boolean`,
  `sortOrder Int`, timestamps. Tenant-integrity `@@unique([dealershipId, id])`.
- `Deal`: the agreed deal, a snapshot (values as agreed, even if inventory or products change later):
  `dealershipId`, `id`, `leadId`, `customerId`, `conversationId?`, `vehicleId`, `vehicleLabel`,
  `structure` (`CASH` | `FINANCE` | `LEASE`), `listPrice`, `discount`, `products Json`
  (`[{ productId, name, price }]`), `fulfilment` (`PICKUP` | `DELIVERY`), `deliveryFee`, `deliveryAddress?`,
  `tradeValue`, `down`, `termMonths?`, `frequency?`, `apr?`, `payment?`, `totals Json` (the server's quote
  breakdown), `preferredTiming String?`, `status` (`AGREED` | `CANCELLED`), timestamps. One `AGREED` deal per
  lead: recording again replaces it (the old one becomes `CANCELLED`).
- `CreditCheckRequest`: `dealershipId`, `id`, `customerId`, `leadId`, `conversationId`, `channel`
  (`EMAIL` | `SMS`), `destination`, `statement` (the exact text the customer was asked), `locale`,
  `status` (`PENDING` | `CONSENTED` | `DECLINED`), `customerReply String?` (verbatim), `aiRunId String?`
  (the turn that heard the reply), `consentVia` (`CHAT` | `VOICE`), `consentedAt?`, `notificationId?`,
  timestamps.

### Lead workflow

`LEAD_STATUS_TRANSITIONS`: `QUALIFIED → DEAL_AGREED`, `APPOINTMENT_SET → DEAL_AGREED`,
`DEAL_AGREED → WON | LOST | QUALIFIED` (deal fell through). A `dealAgreedPath(from)` helper, like
`appointmentSetPath`, walks `NEW`/`CONTACTED` through `QUALIFIED` so every step is a valid, recorded
transition. Writes go through `LeadWorkflowService` (actor: AI). `WON` is unreachable for the agent.

### Agent tools (`packages/ai/src/tools/closing.ts`, sales agent only)

All read the dealership from `ToolContext`; no tool takes ids the model could forge beyond `stockId` and
`productId`, which the server checks belong to the dealership.

- **`getClosingOptions`** `{}` → active products (id, name, description, price), whether delivery is offered
  with its fee and area, and whether a credit application is available (a URL is configured; the URL itself
  is not shown to the model).
- **`calculatePayment` / `comparePaymentOptions`** gain optional `productIds` and `delivery: boolean`.
  Products and the delivery fee are added to the selling price before tax (HST/GST applies to both), so a
  quote "with Diamond Kote" or "with delivery" is the server's number. An unknown or inactive product is a
  `PRODUCT_NOT_FOUND` tool error; delivery when not offered is `DELIVERY_NOT_OFFERED`.
- **Cash** is a third structure: `calculatePayment` accepts `product: 'cash'` and returns the all-in price
  (price − discount + products + delivery + fees + tax − trade − down) with no payment.
- **`recordDeal`** `{ stockId, structure, termMonths?, frequency?, down?, tradeValue?, apr?, creditTier?,
productIds, fulfilment: 'PICKUP' | 'DELIVERY', deliveryAddress?, preferredTiming? }` → recomputes the quote
  server-side with the same code as `calculatePayment` (deal rules, approved discount from context), refuses a
  rule violation the same way, requires a lead (else `NO_LEAD`: the agent captures name and contact first),
  writes the `Deal`, moves the lead to `DEAL_AGREED` with a staff-readable note, and returns the summary the
  agent reads back. The description tells the agent to call it only after reading the full deal back and
  getting the customer's yes.
- **`requestCreditCheck`** `{ channel: 'EMAIL' | 'SMS' }` → requires a configured URL, a lead, and the
  customer's email/phone on file (the agent saves it with `updateLead` first). Creates a `PENDING` request
  and returns the **consent statement** in the conversation's locale, with the dealership name and the
  masked destination (e.g. `j•••@gmail.com`, `•••-•••-1234`). The agent must say it word for word and wait.
- **`confirmCreditConsent`** `{}` → loads this conversation's latest `PENDING` request and checks, without
  the model's say-so. The customer's message for this turn is not saved until the turn ends, so the runtime
  puts its raw text and whether it was spoken into `ToolContext` (`customerSaid`, `spoken`; new reserved
  fields the model cannot supply):
  1. the latest saved assistant message contains the statement (whitespace and case normalized) and was
     written after the request was created, so the customer was actually asked;
  2. the customer's message this turn is the reply to it (there is no later saved customer message);
  3. that message is a clear yes: a deterministic en/fr-CA matcher (`yes`, `I agree`, `I authorize`, `oui`,
     `j'accepte`, `d'accord`, ...) with no negation or hesitation (`no`, `not`, `don't`, `wait`, `non`,
     `pas`, ...).
     On success: stores the verbatim reply, the AI run id, `CHAT`/`VOICE` (from `spoken`), time;
     status `CONSENTED`; writes an audit event `creditCheck.consented`; queues the link as a `Notification`
     (purpose `credit-check.link`, idempotent per request); returns `{ sent: true }`. A clear no →
     `DECLINED`, returns `{ status: 'declined' }`. Anything else → `{ status: 'unclear' }` and the request
     stays pending; the agent asks again with the statement.

The consent statement lives in `@dealership/config` (en and fr-CA, versioned constant); dealerships cannot
edit it. English draft: "To start your credit application, I'll send a secure link from {dealership} to
{destination}. Submitting the application authorizes {dealership} and its lenders to obtain your credit
report. Do you authorize me to send it? Please answer yes or no."

**Sending.** The link is a message the customer asked for, so it does not need marketing consent, but an
opt-out (`REVOKED`, e.g. STOP) on that channel still blocks it, and the tool reports `CHANNEL_OPTED_OUT`.
The message body is a short bilingual-by-locale text with the URL; quiet hours do not delay it (the customer
is in the conversation). How `createNotification`/delivery express "requested, transactional" is the
builder's call (e.g. a `transactional` flag) as long as opt-outs still block.

### Prompt (sales agent, `packages/ai/src/prompts/library.ts`)

A "Closing" section:

- Once the customer has chosen a vehicle and a payment that works, ask if they want to move forward.
- Offer protection products **once**, after the payment is settled and before recording the deal: one or two
  sentences each, with the payment difference from `comparePaymentOptions`. If the customer declines or
  doesn't engage, never raise them again. Never imply they are required or include them unasked.
- Ask pickup or delivery (only offer delivery when `getClosingOptions` says it is offered; state the fee and
  area; take the delivery address).
- Read the whole deal back (vehicle, price, products, delivery fee, structure, payment, all-in) from a
  server quote, get a clear yes, then `recordDeal`.
- For finance or lease: offer the credit application, ask email or text, `requestCreditCheck`, say the
  statement word for word, wait, then `confirmCreditConsent` on the reply. Never say the link was sent unless
  the tool says so. Never say the customer is approved.
- Tell the customer what happens next: the sales team finalizes the paperwork and confirms the pickup or
  delivery time; delivery or pickup is scheduled once the paperwork is done.

### API (`apps/api`)

- `ClosingToolsService` (in `apps/api/src/ai/`) implements the new `ToolServices.closing` port: options,
  record deal (through `LeadWorkflowService`), credit request and confirmation (with `AuditService`), sending
  through the notifications service.
- `GET/PUT /settings/closing` and `GET/POST/PATCH/DELETE /settings/protection-products`, permission
  `dealership:manage` (read: `dealership:read`), `@Audited(...)`, tenant from `@CurrentTenant()`, another
  dealership's product is `404`. URL must be `https://`.
- `GET /leads/:id` includes the lead's agreed deal and credit-check requests (status, channel, time,
  verbatim reply) for staff.

### Web (`apps/web`)

- **Settings → Closing**: credit application URL; delivery offered, fee, area; product list with add, edit,
  deactivate, reorder. Both catalogs.
- Lead detail shows the agreed deal and the credit consent record; `DEAL_AGREED` gets a label and a badge in
  both catalogs, and staff can move it to `WON`, `LOST` or `QUALIFIED`.

## Tests

- Config: transitions and `dealAgreedPath`; the consent yes/no/unclear matcher in both languages (including
  "yes but wait", "no", "oui", "pas maintenant", "ok sure", "sounds good"); statement text per locale.
- AI tools (fake services): quote with products and delivery; cash; unknown product; delivery not offered;
  `recordDeal` refuses a rule violation and without a lead; consent flow refuses when the statement was not
  said, when the reply predates the request, when unclear; sends only on a clear yes.
- API integration (real Postgres): settings and products CRUD with tenant isolation and audit; `recordDeal`
  writes the deal and lead history; credit consent writes the record, audit event and one notification; an
  opt-out blocks it; another dealership's records are 404.
- Sales agent eval: a quote → products offered once → declined → delivery → read-back → recorded →
  credit consent → link sent, in English and French; the agent never re-offers a declined product.
- Playwright: Settings → Closing saves and lists products; the lead page shows `DEAL_AGREED` and the deal.

## Left to the builder (my calls, flagged for review)

- Delivery area is free text, not a radius: without geocoding the agent cannot check distance, so staff
  confirm the address.
- Product name and description are entered once by staff; the agent translates when speaking French.
- Products and delivery fee are taxed at the deal rules' tax rate.
- A new `recordDeal` replaces the lead's previous agreed deal (old one `CANCELLED`) so the customer can change
  their mind before staff finalize.
- The credit link is the dealer's URL as configured, with no tracking token.
- Recording a deal does not hand the conversation off: the agent keeps helping (credit link, questions).
  Staff see the lead as `DEAL_AGREED` in the leads list; a staff alert for new deals is a later follow-up.
