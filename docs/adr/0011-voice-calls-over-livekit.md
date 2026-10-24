# ADR-0011: Voice calls over LiveKit, with the rules in the tools

- Status: Accepted
- Stage: 12.2
- Supersedes: ADR-0009 (the WebSocket transport, browser turn-taking and routing every spoken reply
  through the orchestrator)

## Context

ADR-0009's call sends whole utterances over a WebSocket. Each reply waits for transcription, a full
orchestrator turn and synthesis, and turn-taking is half-duplex because the browser's echo cancellation
doesn't see the page's audio, so the customer can't interrupt by voice. The product goal is a call that
feels like a good salesperson: quick, interruptible, and able to quote and negotiate instead of handing
off early.

Two designs were considered:

1. **LiveKit for audio only**, sending each utterance to the orchestrator turn. Every reply still passes
   the orchestrator's guardrails, but latency stays a full turn (about a second or more).
2. **A LiveKit Agents worker with its own LLM loop**, streaming speech-to-text, LLM and text-to-speech,
   calling the backend for every tool.

The user chose speed (option 2), and LiveKit only: the WebSocket path is removed, with French voice to
come later.

## Decision

1. **Transport:** WebRTC through LiveKit (Cloud first; a self-hosted server works with the same env).
   `POST /chat/call` (widget session token) creates a `VoiceCall` row and a room, dispatches the agent,
   and returns a participant token for that room only. LiveKit's echo cancellation sees the agent's
   audio, so voice interruption comes back.
2. **The worker** (`apps/voice-agent`, `@livekit/agents` for Node): Groq Whisper v3 Turbo, the Groq LLM
   (`AI_MODEL_VOICE`, else `AI_MODEL`), Orpheus through a small TTS adapter, Silero VAD and LiveKit's
   English turn detector.
3. **The backend is the brain.** The worker holds no business logic. Every tool call goes to
   `/internal/voice/calls/:callId/tools/:name` (authenticated with `VOICE_AGENT_SECRET`), which runs the
   shared `ToolExecutor` with the call's `ToolContext`. The dealership comes from the `VoiceCall` row,
   never from the request or the model. Tool results include a short spoken summary and a voice view
   (at most 3 vehicles, no VINs or URLs).
4. **Rules live in the tools, not the prompt,** because spoken replies no longer pass the orchestrator's
   guardrails:
   - payment math only in `calculatePayment` / `comparePaymentOptions`, and every spoken quote ends with
     "That's an estimate, subject to credit approval", added by the summary, not the model;
   - offers through `checkOffer`, which computes the implied discount: within the agent's limit it
     applies, above it a manager must approve (handoff), below the vehicle's optional `floorPrice` it is
     refused. The floor is never returned to the model;
   - no final sale, approval or confirmed rate is ever stated by the agent.
5. **A check before speech:** each sentence the LLM writes is checked before synthesis. Money amounts,
   rates and terms must appear in this call's tool results, or the sentence isn't spoken. A payment
   without the disclosure gets it appended, and promises of approval are refused.
6. **Orpheus vocal tags:** an allowlist (`cheerful`, `playfully`, `warmly`, `professionally`, `calmly`,
   `reassuringly`), at most one per reply, at a sentence start, never on a sentence with a number or the
   disclosure. Tags are stripped from captions, saved messages and the CRM. Chunks stay under 200
   characters.
7. **The transcript is the conversation's:** each final customer transcript and spoken reply is saved as a
   message in the same conversation (tags stripped server-side too), announced to staff, and counted
   toward the chat rate limit. Staff taking over the conversation ends the call politely.
8. **English only.** The widget hides the Call button in French until a French voice exists.

## Consequences

- Replies start as soon as the first sentence is generated, and the customer can interrupt by voice.
- The orchestrator's graph (routing between sales, service and reception) doesn't run on calls. The voice
  agent is a sales agent with a fixed tool allowlist, so service questions on a call go to a person.
- Guardrails are duplicated in kind: the chat's run after the reply, the voice ones before each sentence.
  Shared pieces (approval-promise patterns, disclosure text) live in `packages/ai` so they don't drift.
- New infrastructure: a LiveKit project (or server) and a long-running worker process, with
  `LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` and `VOICE_AGENT_SECRET`.
- Phone calls can later join through LiveKit SIP into the same worker.
