# ADR-0009: Voice calls with the assistant in the widget

- Status: Superseded by ADR-0011 (LiveKit); kept for the history of the decision
- Stage: 12.1
- Amended by ADR-0010: Groq only, with the platform's key. The OpenAI fallbacks below are gone, so
  French replies are read by the browser.

## Context

Visitors who'd rather talk than type should be able to call the assistant from the dealership's
website, in English or Canadian French. The call has to be the same assistant as the chat: same
conversation, tools, guardrails (SPEC §28), handoff (SPEC §27) and audit trail. Dealerships currently
test with Groq only. Three designs were considered:

1. Twilio Voice JS SDK: a phone call bridged into the browser. It needs a Twilio account and numbers
   before any call works, and still needs speech recognition and a voice for the assistant.
2. A realtime speech-to-speech model over WebRTC. The model hears and speaks directly, so its spoken
   answer can't be checked by the guardrails before the customer hears it, and it would bypass the
   orchestrator.
3. **Speech-to-text, the existing agent, then text-to-speech**, with the audio over a WebSocket.

## Decision

We use option 3.

1. **Turn-taking happens in the browser.** The widget measures the microphone level, with a noise floor
   that follows the room. About 0.9 s of silence ends an utterance, and a short dip between syllables
   doesn't. Each utterance is recorded with `MediaRecorder` (Opus) and sent as one binary frame on
   `/chat/voice`. Recording starts before speech is detected, so the first syllable isn't lost.
2. **WebSocket, not WebRTC.** Turns are whole utterances, so streaming audio frames in real time adds
   nothing. A WebSocket needs no STUN/TURN or media server, and reuses the chat's session token and
   origin rules.
3. **Speech-to-text**: Groq Whisper (`whisper-large-v3-turbo`), else OpenAI (`whisper-1`), with the
   dealership's keys (ADR-0008). Segments Whisper marks as probably not speech are dropped, so noise
   isn't sent to the agent as words.
4. **The transcript is a normal customer message.** It goes through `ChatSessionService.send`, so it is
   stored, rate-limited, serialized and answered by the orchestrator like typed text. The turn is marked
   `spoken`, and the agent's prompt then gets `channel.voice@v1`: short spoken sentences, no markdown,
   read back contact details.
5. **Text-to-speech, one sentence at a time** (at most 200 characters, Orpheus's limit), so the first
   sentence plays while the next is made.
   - **English:** Groq Orpheus (`canopylabs/orpheus-v1-english`, WAV), else OpenAI `gpt-4o-mini-tts`.
   - **French:** OpenAI only, since Groq's voices are English (and Saudi Arabic) only. Without an OpenAI
     key, or when every voice fails, the browser's own `speechSynthesis` reads the reply (or what's
     left of it) in the conversation's language. A call is never silent.
6. **The microphone is not listened to while a reply plays** (amended, see below). An Interrupt button
   stops the reply. The widget stops playing and tells the server, which stops sending that reply's
   audio, and audio already on its way for that reply is dropped. Listening resumes 0.6 s after a reply
   ends, once the room's echo has died down. As a backstop, the server ignores a transcript that is
   nearly word for word one of the last two replies (most of its three-word runs), so the assistant
   never answers itself. A customer reusing the question's words ("I would like to book a test drive")
   stays below that bar.
7. **Limits:** 2 MB per utterance, 20 minutes per call, the chat's message rate limit (counted before
   transcribing), and audio types from a fixed list.
8. **Staff takeover:** staff replies in the conversation are spoken on the call. A handoff reply is
   spoken, then the call ends.
9. **Offered only when it can be answered:** calling needs a Groq or OpenAI key. Without one, the
   widget config falls back to chat whatever the mode. The Call button no longer dials a phone number,
   and the number field is removed.

## Consequences

- No new infrastructure or vendor is needed, and the guardrails see every reply before it is spoken.
- Latency is one utterance, plus a transcription, the agent's turn and the first sentence's synthesis:
  typically a second or two. It is not a phone-grade, full-duplex conversation.
- French has a natural voice only with an OpenAI key. With Groq alone, quality depends on the visitor's
  browser voices.
- Phone calls (a Twilio number calling into the same pipeline) remain a later, separate stage. They can
  reuse the speech services and spoken turns, with Twilio Media Streams in place of the widget.

## Amendment: no voice interruption

The first version let the visitor interrupt a reply by talking over it, and kept listening while the
reply played. On laptops and phones with speakers, the reply came back through the microphone. The
browser's echo cancellation doesn't reliably remove a page's `<audio>` playback, and never the
browser's own voice (`speechSynthesis`, played by the operating system). So the reply's echo counted
as the visitor talking: it cut the reply short, was transcribed, and the assistant answered its own
words. Turn-taking is now half-duplex: the visitor talks when the assistant is done, or presses
Interrupt. Interrupting by voice could come back with audio routed through WebRTC (whose echo
canceller does see it) or with headphone detection.
