# Voice calls over LiveKit: design

Date: 2026-10-23. Stage 12.2. ADR-0011 (supersedes ADR-0009's transport).

## Why

The widget's voice call (Stage 12.1) sends whole utterances over a WebSocket and is half-duplex: the
customer can't interrupt by voice, and every reply waits for transcription, a full orchestrator turn
and synthesis. The goal is a call that feels like talking to a good salesperson: quick replies,
interruptions that work, and an agent that sells and quotes payments itself instead of handing off
early.

The user chose speed over routing every reply through the orchestrator's guardrails. So the call runs
in a LiveKit Agents worker with its own LLM loop, and the backend stays the brain through tools: the
rules that matter (price floor, approval threshold, payment math, disclosure) live in the tools and in
a check on every spoken sentence, not in the prompt.

## Goals

- A **Call** button in the existing widget starts a browser call (WebRTC) with the assistant.
- LiveKit Agents worker: Groq Whisper v3 Turbo (speech-to-text), Groq LLM, Groq Orpheus
  (text-to-speech). Voice interruptions work (WebRTC echo cancellation sees the agent's audio).
- The voice agent uses the **same tools and services** as the chat agent, executed by the API.
- It quotes payments, handles offers, books test drives, captures leads and hands off to a person.
- Live captions in the widget; the call's transcript is saved to the same conversation, so staff see
  it in the inbox and on the lead.
- LiveKit Cloud first; a self-hosted LiveKit server must keep working (only env changes).

## Non-goals

- Phone calls (SIP), French voice, custom voices. A widget in French shows no Call button until French
  voice exists.
- Keeping the WebSocket voice path: it is removed (user's decision: "strictly LiveKit").
- New dealership-wide deal-rule settings: the agent's limit and approval threshold stay the existing
  deal rules (the new per-vehicle floor is the only new setting).

## Anti-goals (a failure even if it works)

- The agent speaks a price, payment, rate or discount that no tool returned.
- The agent promises a sale, credit approval or rate, or quotes a payment without the disclosure.
- The model supplies or can influence `dealershipId` (or any tenant field), or one dealership's call
  can reach another's data.
- Vocal tags (`[cheerful]`) appear in captions, transcripts or the CRM.
- The agent reads out tables, VINs, URLs or legal text.
- A vehicle's floor price reaches the model, the customer or the widget.

## Constraints

- Repo rules in `CLAUDE.md` (tenant from the server, permission and audit decorators on every route,
  bilingual strings, date-fns, `{ code, message }` errors, real Postgres in integration tests).
- Stage 5.3 (deal closing) is uncommitted in another checkout and changes `packages/ai/src/tools/deals.ts`
  and `packages/config/src/deal-rules.ts`. **This stage does not edit those two files.** When 5.3
  lands, its tools join the voice allowlist with spoken summaries in a follow-up.
- Groq only (ADR-0010); models from env.
- CI doesn't run (GitHub Actions fails to start); local checks are the gate.

## Design

### 1. Shape

```
widget ──WebRTC──▶ LiveKit room "call-<callId>" ◀── apps/voice-agent (LiveKit Agents worker)
  │                                                    │  STT, LLM, TTS: Groq
  │ POST /chat/call (widget session token)             │  tools, turns, end: HTTP to the API
  ▼                                                    ▼
apps/api ─── VoiceCall row (dealership, conversation, tool context) ─── ToolExecutor / services
```

### 2. Starting a call (API)

- `POST /chat/call`, authenticated by the widget's chat session token (same as `/chat/messages`), with
  the same origin check. Refused with `VOICE_UNAVAILABLE` unless LiveKit is configured
  (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`), a Groq key exists, and the conversation's
  locale is `en`. One active call per chat session (`CONFLICT` otherwise).
- Creates a `VoiceCall` row: `id`, `dealershipId`, `conversationId`, `roomName`, `status`
  (`ACTIVE | ENDED`), `endReason`, `toolContext` (JSON: `customerId`, `leadId`, `appliedDiscounts`,
  seeded from the conversation's checkpoint state when there is one), `startedAt`, `endedAt`.
- Creates the room, dispatches the agent to it (explicit agent dispatch, metadata `{ callId }` only),
  and returns `{ url, token, callId }`. The participant token: identity `visitor-<sessionId>`, this room
  only, publish microphone, subscribe, 20 minutes.
- Audited (`voice_call.started`, `VoiceCall`). Rate-limited like a chat message.
- Widget config (`voiceAvailable`) uses the same availability check; `widget.mode` falls back to chat
  without it, as today.

### 3. Internal API for the worker

Routes under `/internal/voice/calls/:callId`, `@Public()` plus a guard that requires
`Authorization: Bearer <VOICE_AGENT_SECRET>` (constant-time compare). The dealership always comes from
the `VoiceCall` row, never from the request. An unknown or ended call is `404 NOT_FOUND`.

- `GET  /context`: dealership name, advisor name, city and province (for the prompt), locale, the
  conversation's recent visible messages (so a call that starts mid-chat has context), and whether a
  person already has the conversation.
- `POST /tools/:name` `{ arguments }`: runs the tool through the shared `ToolExecutor` with the call's
  `ToolContext` and the voice allowlist (`UNKNOWN_TOOL` outside it). Updates `toolContext` from
  `remember()`. Returns `{ result, speak?, handedOff }`, where `speak` is the spoken summary (section 5) and `result.data` is the voice view of the data. Tool calls are recorded like chat's (ToolCall,
  against one `AIRun` per call, agent `voice`).
- `POST /turns` `{ role: 'USER' | 'ASSISTANT', content }`: saves a message to the conversation with
  vocal tags stripped (server strips again; never trust the worker), announces it to staff, counts the
  customer's turns toward the chat rate limit. If staff have taken the conversation, it returns
  `handedOff: true`.
- `POST /end` `{ reason }`: `HANGUP | HANDOFF | TIME_LIMIT | ERROR`. Marks the call ended.

Audit: the internal routes are `@NotAudited(...)`: messages, ToolCalls and the call row are the record.
Starting and ending a call are audited events written by the service.

### 4. Tools (phase 1)

The voice agent uses the existing tools; the plan's names map to them:

| Plan             | Tool(s)                                            | Voice rules                                                               |
| ---------------- | -------------------------------------------------- | ------------------------------------------------------------------------- |
| search_inventory | `searchInventory`                                  | at most 3 results to the model                                            |
| get_vehicle      | `getVehicle`                                       | VIN and URLs removed from the voice view                                  |
| quote_payment    | `calculatePayment`, `comparePaymentOptions`        | spoken disclosure always added                                            |
| check_offer      | **new `checkOffer`**                               | see below                                                                 |
| book_test_drive  | `findAppointmentAvailability`, `createAppointment` | spoken confirmation reads back the date and time in the dealership's zone |
| capture_lead     | `createLead`, `updateLead`                         | voice requires `customerAgreed: true` before saving contact details       |
| handoff_to_human | `requestHumanHandoff`                              | always allowed; ends the call after the goodbye                           |

Also allowed on calls: `getDealershipInfo`, `searchKnowledge` (policies only, SPEC §20),
`estimateTrade`, `applyDiscount`, `compareVehicles` (at most 3).

**`checkOffer`** (new, `packages/ai/src/tools/offers.ts`, shared by chat and voice): input
`{ stockId, offerPrice }`. The model never subtracts: the tool computes the discount the offer implies.

Both limits apply (user's decision): the dealership-wide deal rules, and an optional **floor price
per vehicle**.

- Offer at or above the current price: `at_price` (no discount needed).
- Implied discount within the agent's limit (`maxDiscountWithoutApproval`) and not below the
  vehicle's floor: `applied`, stored as `applyDiscount` does (`remember({ appliedDiscounts })`), so
  later quotes use it.
- Below the vehicle's floor (when it has one): `below_floor`, refused. The tool returns the lowest
  price the agent may offer on its own (the higher of the floor and list price minus the agent's
  limit), never the floor itself.
- Otherwise (above the agent's limit, not below the floor): `needs_approval`; the agent says a manager
  must approve and calls `requestHumanHandoff` with `MANAGER_APPROVAL`.

`applyDiscount` also refuses a discount that goes below the vehicle's floor. That is a small change in
`deals.ts`, the one edit this stage makes there (coordinate with Stage 5.3). It reuses
`@dealership/config` helpers. The chat agent learns to use `checkOffer` from the tool descriptions
(`applyDiscount`'s points to it), not a new sales prompt version, since Stage 5.3 adds `agent.sales` v6.

**Floor price per vehicle.** A new nullable `Vehicle.floorPrice` (`Decimal(12,2)`), set by staff on the
vehicle page (`inventory.manage` permission, audited). It never leaves the server: not in
`searchInventory`, `getVehicle` or any API response except the staff vehicle page; tools read it
through a separate `services.inventory.floorPrice(context, vin)`, read from the local `Vehicle` row by
VIN, whichever provider serves the inventory. Staff set it with `PUT /vehicles/:id/floor-price`, also
for DMS-backed dealerships. Inventory sync from a DMS never
overwrites it. Without one, only the deal rules apply (as today).

**Disclosure.** Every spoken payment quote ends with "That's an estimate, subject to credit approval."
Added by the summary function, not the model. The saved transcript keeps it.

### 5. Spoken summaries and voice views (`packages/ai/src/voice/`)

Pure functions, unit-tested:

- `voiceView(tool, data)`: trims data for the model (top 3, no VIN/URL fields).
- `speakable(tool, result, rules)`: a short English sentence built only from the result's fields, e.g.
  "The 2024 Kicks SV is $275.72 every two weeks over 84 months at 9.99%, with $0 down. That's an
  estimate, subject to credit approval." Errors get a speakable line too (`VEHICLE_NOT_FOUND`).
- Money is written as `$275.72` / `$23,998` (Orpheus reads these well; verify in phase 4).

The model is told to say the `speak` line (it may add one short question after it).

### 6. Spoken-sentence check (worker, before TTS)

Every sentence the LLM produces passes `checkSpoken(sentence, toolResultsThisCall)` before synthesis:

- Every money amount, percentage and number of months/payments in the sentence must appear in a tool
  result from this call (normalized: `$23,998` = `23998`). Years, counts up to 3 and times read back
  from a booking are allowed. A failing sentence is not spoken; the agent says "Let me get you an exact
  number on that" and the turn is logged as a guardrail event.
- A sentence that quotes a payment must be followed by the disclosure in the same reply; if the model
  dropped it, the worker appends it.
- Promises of approval, a final sale or a confirmed rate ("you're approved", "that rate is locked")
  are refused with the same pattern list the chat guardrails use (shared from `packages/ai`).

### 7. Vocal tags

`prepareSpeech(reply)` in `packages/ai/src/voice/`:

- Allowlist: `[cheerful]`, `[playfully]`, `[warmly]`, `[professionally]`, `[calmly]`, `[reassuringly]`.
- At most one per reply, only at the start of a sentence; a tag on a sentence with a digit or the
  disclosure is removed. Any other `[...]` is removed (non-verbal tags like `[laughs]` stay off until
  tested in the Groq playground).
- `stripTags(text)` for captions, `/turns` and the CRM.
- Chunks under 200 characters, split at sentence then clause boundaries (reuse `speechPieces`).

### 8. The worker (`apps/voice-agent`)

- `@livekit/agents` 1.9.x (Node), `@livekit/agents-plugin-openai` (`STT.withGroq`,
  model `whisper-large-v3-turbo`; `LLM.withGroq`, model from `AI_MODEL_VOICE`, else `AI_MODEL`),
  `@livekit/agents-plugin-silero` (VAD), `@livekit/agents-plugin-livekit` (English turn detector).
- **Orpheus TTS:** a small `tts.TTS` subclass calling Groq's speech endpoint
  (`canopylabs/orpheus-v1-english`, WAV), decoding WAV to PCM audio frames. Voice from env
  (`VOICE_TTS_VOICE`, default the current one in `speech.ts`).
- On job start: read `callId` from dispatch metadata, `GET /context`, build the voice prompt, start an
  `AgentSession` with the tools as LiveKit `llm.tool`s whose `execute` posts to `/tools/:name`.
- Overrides the TTS node to run sections 6 and 7 on the text stream.
- Saves each final user transcript and each spoken assistant reply via `/turns` (tags stripped).
- Greets first ("[warmly] Hi, this is {advisorName} at {dealershipName}. What can I help you find?").
- Ends the call on handoff (after the goodbye), on `handedOff` from `/turns`, when the visitor leaves,
  or at 20 minutes, and posts `/end`.
- Groq 429s: the plugins' retry with backoff; after that the agent says it's having trouble and offers
  a callback via `requestHumanHandoff`.
- Env: `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `GROQ_API_KEY`, `AI_MODEL`,
  `AI_MODEL_VOICE`, `API_URL`, `VOICE_AGENT_SECRET`. Runs `pnpm --filter @dealership/voice-agent dev`.

### 9. Voice prompt

A new prompt `sales.voice@v1` in the prompt library (separate from the chat sales prompt):

- One or two sentences, then one question. At most three options. No lists, tables, VINs, URLs or
  legal text: offer to text or email them instead (capture contact with consent, then `updateLead`).
- Sell like the chat agent (discover, recommend, quote, negotiate, close a test drive) and hand off only
  in the chat prompt's "When you MAY hand off" cases.
- Say tool `speak` lines as given. Never compute numbers. Vocal-tag rules from section 7.
- English only for now.

### 10. Widget (phase 3)

- `livekit-client` bundled into `widget.js` (esbuild already bundles).
- Call button and the "call or chat" choice reuse today's UI; shown only when `voiceAvailable` and the
  widget language is English.
- Flow: request the mic (`getUserMedia`; denied → existing `micDenied` message), `POST /chat/call`,
  connect, publish mic. States: connecting, listening, assistant speaking, ended (hangup, handoff,
  time limit, error), shown in the existing call bar. Mute and Hang up stay; the Interrupt button goes
  (voice interruption works).
- Live captions from LiveKit transcription streams, shown in the thread as they arrive, tags stripped.
  When the call ends, the widget reloads the transcript, so the thread shows the saved messages.
- Strings stay in the widget's own `en` / `fr-CA` tables (as today).

### 11. Removed

`apps/api/src/chat/voice.gateway.ts`, `voice.ts` (moved: availability check), the WebSocket client and
browser turn-taking in `widget.js`, `VoiceServerEvent` types, `isEcho`, and the WebSocket speech tests.
`speechPieces` and the Orpheus request code move to `packages/ai/src/voice/` for the worker.

## Testing

- **Unit (packages/ai):** spoken summaries per tool; disclosure always on payment quotes; voice views
  (top 3, no VIN); `checkOffer` all four outcomes with fake services, with and without a floor;
  `applyDiscount` refused below the floor; `checkSpoken` (tool numbers pass,
  invented numbers fail, missing disclosure appended, approval promises refused); `prepareSpeech`
  (allowlist, one tag, no tag on numbers, chunk sizes); `stripTags`.
- **API integration (real Postgres):** `/chat/call` (availability, French refused, one call per
  session, origin, token scope); internal routes (wrong secret 401, unknown or other dealership's call
  404, ended call 404, reserved arguments refused, tool outside the allowlist refused, `toolContext`
  persisted, turns saved without tags, staff takeover returns `handedOff`).
- **Worker:** Orpheus TTS with a fake fetch (WAV decode, chunking); the tool bridge with a fake API.
- **Floor price:** integration test that it's saved and audited, absent from tool results and public
  API responses, and untouched by inventory sync; Playwright for setting it on the vehicle page.
- **Playwright:** Call button visibility (English yes, French no), mic denied message. A full call
  can't run without a LiveKit server and Groq; it is a documented manual check against
  `livekit-server --dev`.
- **Phase 4 (written up in `docs/voice-testing.md`):** noisy room, interruptions, counter-offers,
  every spoken number matches tool output (from the call's ToolCalls vs transcript), Groq rate limits
  at peak.

## Decided with the user

- LiveKit Agents worker with its own LLM loop (faster) rather than the orchestrator per turn.
- LiveKit only; the WebSocket voice path is removed. French later.
- Build without waiting for Stage 5.3 and without touching its files (left to me: "the best approach").
- Price limits: both the dealership-wide deal rules and an optional floor price per vehicle.

## My calls (check these)

- No Call button in French until French voice exists.
- `checkOffer` as a new shared tool so the model never subtracts.
- Spoken disclosure text: "That's an estimate, subject to credit approval."
- Dealership-wide limits: the existing deal rules (agent limit $500 or 2%, manager above $1,000).
- The floor is never revealed; a refused offer gets the lowest price the agent may offer on its own.
- `customerAgreed: true` required by voice before saving contact details.
- Develop against local `livekit-server --dev`; Cloud keys via env later.
- TypeScript worker in the monorepo (`apps/voice-agent`).

## Left to the builder

Exact file layout inside the worker, the WAV decoder, the caption UI details, error copy beyond the
existing strings, and how the AIRun per call is summarized.
