# ADR-0006: Follow-up send decisions are rule-based; the LLM only drafts

**Status:** Accepted · **Stage:** 9.2

## Context

The follow-up agent (SPEC §17) messages customers without a person in the loop: after a new lead, a
test drive, a quote request, a silent chat, and before appointments. Wrong or repeated messages cost
trust, and in Canada they can breach CASL. Unlike the chat, nobody reads the output before it goes out.

## Decision

- **Rules decide whether, when and how often.** A message goes out only when all of these hold:
  - the dealership's `FollowUpRule` for the trigger is on;
  - its subject is still relevant (the lead is still `NEW`/`CONTACTED`, the appointment still booked,
    the customer hasn't replied);
  - a template exists in the customer's language;
  - the notification policy allows it: consent, a daily limit per customer, and quiet hours for SMS.

  These checks are code (`runFollowUp`, `decideDelivery`). The LLM is never asked whether to send.

- **One message per event.** `FollowUp` is unique per trigger, subject and attempt, and `Notification`
  per idempotency key, so a repeated trigger, a retried job or a duplicate scan produces one message.
  Further attempts are scheduled only while the subject stays relevant, up to `maxAttempts`.
- **The LLM only words it**, and only when the rule allows (`useAssistant`).
  - It rewrites the approved, rendered template (`follow-up.draft@v1`) in the customer's language.
  - A draft is discarded for the template when it is too long, drops the STOP/ARRÊT instruction, or
    adds amounts, links, phone numbers or email addresses the template didn't have.
  - If the model fails, the template is sent.
- **Language.** Messages use `Customer.preferredLocale`. A dealership's custom templates must cover a
  language for it to be sent. A missing one skips the follow-up (`UNTRANSLATED_TEMPLATE`) instead of
  falling back to another language.

## Consequences

- Follow-ups are predictable and testable without a model, and a dealership can turn them off per
  trigger.
- Personalization is limited to wording. Anything factual must already be in the template or its
  variables.
