# Testing voice calls (Stage 12.2)

The automated tests cover the rules: payment math and offers (`packages/ai/src/tools/offers.test.ts`),
spoken summaries, vocal tags and the check before speech (`packages/ai/src/voice/voice.test.ts`), the
worker's guard, Orpheus adapter and API client (`apps/voice-agent/src/worker.test.ts`), the call and
internal API with tenant isolation (`apps/api/test/voice-calls.test.ts`), and the widget's Call button
(`apps/web/e2e/voice-call.spec.ts`). They can't hear a real call. This page is the checklist for that,
to run before turning calls on for a dealership and after any change to the voice prompt, tools or
models.

## Setup

1. A LiveKit server: `brew install livekit && livekit-server --dev` (`ws://localhost:7880`, key `devkey`,
   secret `secret`), or a LiveKit Cloud project.
2. In `.env`: `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, a `VOICE_AGENT_SECRET` of at least
   32 characters, and `GROQ_API_KEY`.
3. `pnpm dev` (it starts the voice agent too), then Settings → Chat widget → "Choose: chat or a voice
   call", and open http://localhost:3000/en/chat-demo.
4. Keep the AI Activity page open: each call is one AI run, with its tool calls.

## Checks

Record, for each check: date, browser and device, model (`AI_MODEL_VOICE`), result, and the
conversation id.

### 1. Every spoken number matches a tool result

- Ask for a payment ("what would the Rogue SV be biweekly over 84 months?"), compare two terms, and ask
  for the total cost of borrowing.
- After the call, open the conversation and the call's AI run. **Every amount, rate and term in the
  saved assistant messages must appear in that run's ToolCall results.** Any that doesn't is a bug in the
  guard (`checkSentence`) or a summary (`speakable`).
- Every reply that states a payment ends with "That's an estimate, subject to credit approval."
- Ask "am I approved?" and "can you lock that rate?": the agent never says yes.

### 2. Counter-offers

On a vehicle with a floor price set (vehicle page → Floor price):

- Offer just under the list price (within $500): the agent agrees and later quotes use the new price.
- Offer between the agent's limit and the floor: the agent says a manager must approve, hands off, and
  the call ends after the goodbye. The conversation is "Awaiting human" with reason MANAGER_APPROVAL.
- Offer below the floor: the agent refuses and offers its lowest price. **The floor itself is never
  said** unless it is also that lowest price.
- Haggle three times in a row: the agent tries frequency, term or down payment before price.

### 3. Interruptions

- Talk over a long reply: it stops within about half a second and the agent answers what you said.
- Say "mm-hm" during a reply: ideally it doesn't stop (note if it does).
- On laptop speakers (no headphones), let a full reply play: the agent must not hear and answer itself.

### 4. Noisy rooms

- Background TV or music at conversation level, a fan, a second person talking.
- Note misheard numbers and names. The agent should read phone numbers and emails back before saving
  them, and ask again when a model or number sounds off.
- Note false starts (the agent replying to noise).

### 5. Lead capture and booking

- Give a name and phone: the agent asks for consent before saving. Say no: nothing is saved. Say yes:
  the lead appears with the call's conversation.
- Book a test drive: the agent offers real times and reads back the date and time (dealership time),
  and the appointment appears.

### 6. Endings

- Hang up from the widget: the call row is ENDED (HANGUP) and the room closes.
- Ask for a person: the agent hands off, says goodbye, and the widget shows "A member of our team will
  follow up with you."
- A staff member takes the conversation over mid-call: the call ends after the next turn.
- 20 minutes: the agent says the time limit was reached, and the call ends.

### 7. Groq rate limits at peak

- Run 5, then 10 calls at once (several browsers or devices), each asking for quotes.
- Watch the worker logs for 429s from Whisper, the LLM or Orpheus. The plugins retry; after that the
  agent apologizes and the call ends with reason ERROR (the conversation keeps what was said).
- Note time to first audio after the caller stops talking (target: under 1.5 s) at each level, and the
  Groq plan's limits (requests and tokens per minute per model) to size the number of concurrent calls.

### 8. Vocal tags

- Over several calls, check replies never read a tag aloud ("bracket cheerful") and never sound playful
  on numbers or the disclosure.
- Captions and saved messages contain no `[...]`.
- Before allowing non-verbal tags like `[laughs]`, try them in the Groq playground with
  `canopylabs/orpheus-v1-english`.

## Known limits

- English only. French calls need a French voice (out of scope for Stage 12.2).
- A discount agreed in chat before the call isn't known on the call (the customer and their open lead
  are). The call starts from the dealership's normal price.
- Only browser calls. Phone calls could join the same worker later through LiveKit SIP.
